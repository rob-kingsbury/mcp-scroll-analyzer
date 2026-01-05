#!/usr/bin/env node

/**
 * MCP Scroll Animation Analyzer
 *
 * Unlike GSAP generation MCPs (like gsap-master-mcp-server), this MCP
 * focuses on ANALYZING existing websites to extract and understand
 * scroll animations built with GSAP, ScrollTrigger, Lenis, and other libraries.
 *
 * Key capabilities:
 * - Open any webpage in a real browser (Playwright)
 * - Scroll through and record scroll-triggered animations
 * - Extract GSAP/Lenis code from the page
 * - Capture screenshots and video
 * - Interact with the page (click, hover, etc.)
 * - Generate reports mapping animations to code
 */

import { Server } from "@modelcontextprotocol/sdk/server/index.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import {
  CallToolRequestSchema,
  ListToolsRequestSchema,
  ListResourcesRequestSchema,
  ReadResourceRequestSchema,
} from "@modelcontextprotocol/sdk/types.js";
import { chromium, Browser, Page, BrowserContext } from "playwright";
import * as fs from "fs";
import * as path from "path";

// Store for analysis results
interface ScrollFrame {
  scrollY: number;
  scrollPercent: number;
  timestamp: number;
  screenshotPath?: string;
  activeAnimations: AnimationInfo[];
  visibleElements: ElementInfo[];
}

interface AnimationInfo {
  selector: string;
  properties: Record<string, string>;
  gsapData?: GSAPAnimationData;
  scrollTriggerData?: ScrollTriggerData;
}

interface GSAPAnimationData {
  duration: number;
  ease: string;
  fromVars?: Record<string, unknown>;
  toVars?: Record<string, unknown>;
  timeline?: string;
}

interface ScrollTriggerData {
  trigger: string;
  start: unknown;
  end: unknown;
  scrub: unknown;
  pin: boolean;
  markers?: boolean;
  progress?: unknown;
}

interface ElementInfo {
  selector: string;
  tagName: string;
  classList: string[];
  boundingRect: DOMRect;
  computedStyles: Record<string, string>;
}

interface AnalysisResult {
  url: string;
  totalHeight: number;
  viewportHeight: number;
  frames: ScrollFrame[];
  gsapCode: string[];
  lenisCode: string[];
  scrollTriggers: ScrollTriggerData[];
  recordingPath?: string;
  interactions: InteractionEvent[];
}

interface InteractionEvent {
  type: "click" | "scroll" | "hover";
  timestamp: number;
  x?: number;
  y?: number;
  scrollY?: number;
  target?: string;
}

// Global state
let browser: Browser | null = null;
let context: BrowserContext | null = null;
let page: Page | null = null;
let currentAnalysis: AnalysisResult | null = null;
let outputDir = "./scroll-analysis-output";

const server = new Server(
  {
    name: "mcp-scroll-analyzer",
    version: "1.0.0",
  },
  {
    capabilities: {
      tools: {},
      resources: {},
    },
  }
);

// Ensure output directory exists
function ensureOutputDir() {
  if (!fs.existsSync(outputDir)) {
    fs.mkdirSync(outputDir, { recursive: true });
  }
}

// Tool definitions
server.setRequestHandler(ListToolsRequestSchema, async () => {
  return {
    tools: [
      {
        name: "open_page",
        description:
          "Open a webpage in headless browser for analysis. This initializes the browser and navigates to the URL.",
        inputSchema: {
          type: "object",
          properties: {
            url: {
              type: "string",
              description: "The URL to open and analyze",
            },
            viewport: {
              type: "object",
              properties: {
                width: { type: "number", default: 1920 },
                height: { type: "number", default: 1080 },
              },
              description: "Viewport dimensions",
            },
            waitForAnimations: {
              type: "boolean",
              default: true,
              description: "Wait for initial animations to complete",
            },
          },
          required: ["url"],
        },
      },
      {
        name: "scroll_and_record",
        description:
          "Scroll through the entire page while recording video and capturing scroll-triggered animations. Returns analysis of all animations encountered.",
        inputSchema: {
          type: "object",
          properties: {
            scrollSpeed: {
              type: "number",
              default: 100,
              description: "Pixels to scroll per step",
            },
            stepDelay: {
              type: "number",
              default: 100,
              description: "Milliseconds to wait between scroll steps",
            },
            captureScreenshots: {
              type: "boolean",
              default: true,
              description: "Capture screenshots at key scroll positions",
            },
            recordVideo: {
              type: "boolean",
              default: true,
              description: "Record video of the scroll session",
            },
          },
        },
      },
      {
        name: "extract_animation_code",
        description:
          "Extract GSAP, ScrollTrigger, and Lenis code from the current page. Analyzes inline scripts and external JS files.",
        inputSchema: {
          type: "object",
          properties: {
            includeExternalScripts: {
              type: "boolean",
              default: true,
              description: "Also analyze external script files",
            },
          },
        },
      },
      {
        name: "interact_with_page",
        description:
          "Perform interactions on the page (click, hover, scroll to element) while recording.",
        inputSchema: {
          type: "object",
          properties: {
            action: {
              type: "string",
              enum: ["click", "hover", "scroll_to", "type"],
              description: "Type of interaction",
            },
            selector: {
              type: "string",
              description: "CSS selector for the target element",
            },
            value: {
              type: "string",
              description: "Value to type (for type action)",
            },
            waitAfter: {
              type: "number",
              default: 1000,
              description: "Milliseconds to wait after interaction",
            },
          },
          required: ["action", "selector"],
        },
      },
      {
        name: "get_element_animations",
        description:
          "Get detailed animation information for a specific element, including all GSAP tweens and ScrollTriggers affecting it.",
        inputSchema: {
          type: "object",
          properties: {
            selector: {
              type: "string",
              description: "CSS selector for the element to analyze",
            },
          },
          required: ["selector"],
        },
      },
      {
        name: "capture_current_state",
        description:
          "Capture a screenshot and animation state at the current scroll position.",
        inputSchema: {
          type: "object",
          properties: {
            filename: {
              type: "string",
              description: "Custom filename for the screenshot",
            },
          },
        },
      },
      {
        name: "get_scroll_triggers",
        description:
          "Get all ScrollTrigger instances on the page with their configurations.",
        inputSchema: {
          type: "object",
          properties: {},
        },
      },
      {
        name: "analyze_lenis",
        description:
          "Analyze Lenis smooth scroll configuration and behavior on the page.",
        inputSchema: {
          type: "object",
          properties: {},
        },
      },
      {
        name: "generate_report",
        description:
          "Generate a comprehensive report of the scroll animation analysis with code snippets and visual references.",
        inputSchema: {
          type: "object",
          properties: {
            format: {
              type: "string",
              enum: ["json", "markdown", "html"],
              default: "markdown",
              description: "Output format for the report",
            },
          },
        },
      },
      {
        name: "close_browser",
        description: "Close the browser and clean up resources.",
        inputSchema: {
          type: "object",
          properties: {},
        },
      },
      {
        name: "set_output_directory",
        description:
          "Set the directory where analysis output (screenshots, videos, reports) will be saved.",
        inputSchema: {
          type: "object",
          properties: {
            path: {
              type: "string",
              description: "Path to the output directory",
            },
          },
          required: ["path"],
        },
      },
      {
        name: "deep_script_analysis",
        description:
          "Perform deep analysis of all JavaScript on the page, extracting GSAP timelines, ScrollTrigger configs, Lenis setup, and animation patterns with full context.",
        inputSchema: {
          type: "object",
          properties: {
            includeMinified: {
              type: "boolean",
              default: false,
              description: "Attempt to analyze minified scripts (slower)",
            },
          },
        },
      },
      {
        name: "watch_element",
        description:
          "Watch a specific element for style/transform changes during scroll. Useful for understanding exactly how an animation affects an element.",
        inputSchema: {
          type: "object",
          properties: {
            selector: {
              type: "string",
              description: "CSS selector for the element to watch",
            },
            duration: {
              type: "number",
              default: 5000,
              description: "How long to watch (ms)",
            },
            scrollThrough: {
              type: "boolean",
              default: true,
              description: "Scroll through the page while watching",
            },
          },
          required: ["selector"],
        },
      },
      {
        name: "get_animation_css",
        description:
          "Extract all CSS animations and keyframes from the page stylesheets.",
        inputSchema: {
          type: "object",
          properties: {},
        },
      },
      {
        name: "trace_animation_execution",
        description:
          "Inject tracing to capture all GSAP calls in real-time as they execute during scroll.",
        inputSchema: {
          type: "object",
          properties: {
            scrollRange: {
              type: "object",
              properties: {
                start: { type: "number", default: 0 },
                end: { type: "number", default: 100 },
              },
              description: "Scroll percentage range to trace (0-100)",
            },
          },
        },
      },
      {
        name: "export_replicable_code",
        description:
          "Generate standalone, replicable code based on the analyzed animations. Creates a minimal HTML/JS file that recreates the observed animations.",
        inputSchema: {
          type: "object",
          properties: {
            targetElement: {
              type: "string",
              description: "CSS selector for specific element to replicate, or 'all' for everything",
            },
            framework: {
              type: "string",
              enum: ["vanilla", "react", "vue"],
              default: "vanilla",
              description: "Target framework for the generated code",
            },
          },
        },
      },
    ],
  };
});

// Resource definitions
server.setRequestHandler(ListResourcesRequestSchema, async () => {
  const resources = [];

  if (currentAnalysis) {
    resources.push({
      uri: "analysis://current",
      name: "Current Analysis",
      description: "The current scroll animation analysis results",
      mimeType: "application/json",
    });
  }

  // List any saved reports
  ensureOutputDir();
  const files = fs.readdirSync(outputDir);
  for (const file of files) {
    if (file.endsWith(".json") || file.endsWith(".md") || file.endsWith(".html")) {
      resources.push({
        uri: `file://${path.join(outputDir, file)}`,
        name: file,
        description: `Saved analysis report: ${file}`,
        mimeType: file.endsWith(".json")
          ? "application/json"
          : file.endsWith(".md")
          ? "text/markdown"
          : "text/html",
      });
    }
  }

  return { resources };
});

server.setRequestHandler(ReadResourceRequestSchema, async (request) => {
  const { uri } = request.params;

  if (uri === "analysis://current" && currentAnalysis) {
    return {
      contents: [
        {
          uri,
          mimeType: "application/json",
          text: JSON.stringify(currentAnalysis, null, 2),
        },
      ],
    };
  }

  if (uri.startsWith("file://")) {
    const filePath = uri.replace("file://", "");
    if (fs.existsSync(filePath)) {
      const content = fs.readFileSync(filePath, "utf-8");
      return {
        contents: [
          {
            uri,
            mimeType: filePath.endsWith(".json")
              ? "application/json"
              : filePath.endsWith(".md")
              ? "text/markdown"
              : "text/html",
            text: content,
          },
        ],
      };
    }
  }

  throw new Error(`Resource not found: ${uri}`);
});

// Tool handlers
server.setRequestHandler(CallToolRequestSchema, async (request) => {
  const { name, arguments: args } = request.params;

  try {
    switch (name) {
      case "set_output_directory": {
        const { path: dirPath } = args as { path: string };
        outputDir = dirPath;
        ensureOutputDir();
        return {
          content: [
            {
              type: "text",
              text: `Output directory set to: ${outputDir}`,
            },
          ],
        };
      }

      case "open_page": {
        const { url, viewport, waitForAnimations } = args as {
          url: string;
          viewport?: { width: number; height: number };
          waitForAnimations?: boolean;
        };

        ensureOutputDir();

        // Close existing browser if open
        if (browser) {
          await browser.close();
        }

        browser = await chromium.launch({
          headless: true,
        });

        const vp = viewport || { width: 1920, height: 1080 };

        context = await browser.newContext({
          viewport: vp,
          recordVideo: {
            dir: outputDir,
            size: vp,
          },
        });

        page = await context.newPage();

        // Inject animation detection script before navigation
        await page.addInitScript(() => {
          (window as unknown as Record<string, unknown>).__scrollAnalyzer = {
            gsapAnimations: [],
            scrollTriggers: [],
            lenisInstance: null,
            interactions: [],
          };

          // Hook into GSAP if it gets loaded
          const originalDefineProperty = Object.defineProperty;
          (Object.defineProperty as unknown) = function <T>(obj: T, prop: PropertyKey, descriptor: PropertyDescriptor): T {
            if (prop === "gsap" || prop === "ScrollTrigger" || prop === "Lenis") {
              const originalSet = descriptor.set;
              if (originalSet) {
                descriptor.set = function (value) {
                  originalSet.call(this, value);
                  if (prop === "gsap") {
                    (window as unknown as Record<string, unknown>).__gsapRef = value;
                  } else if (prop === "ScrollTrigger") {
                    (window as unknown as Record<string, unknown>).__scrollTriggerRef = value;
                  } else if (prop === "Lenis") {
                    (window as unknown as Record<string, unknown>).__lenisRef = value;
                  }
                };
              }
            }
            return originalDefineProperty.call(Object, obj, prop, descriptor) as T;
          };
        });

        await page.goto(url, { waitUntil: "networkidle" });

        if (waitForAnimations !== false) {
          // Wait for animations to settle
          await page.waitForTimeout(2000);
        }

        // Get page dimensions
        const dimensions = await page.evaluate(() => ({
          totalHeight: document.documentElement.scrollHeight,
          viewportHeight: window.innerHeight,
        }));

        currentAnalysis = {
          url,
          totalHeight: dimensions.totalHeight,
          viewportHeight: dimensions.viewportHeight,
          frames: [],
          gsapCode: [],
          lenisCode: [],
          scrollTriggers: [],
          interactions: [],
        };

        return {
          content: [
            {
              type: "text",
              text: `Page opened: ${url}\nTotal height: ${dimensions.totalHeight}px\nViewport: ${vp.width}x${vp.height}\nReady for analysis.`,
            },
          ],
        };
      }

      case "scroll_and_record": {
        if (!page || !currentAnalysis) {
          throw new Error("No page open. Use open_page first.");
        }

        const {
          scrollSpeed = 100,
          stepDelay = 100,
          captureScreenshots = true,
        } = args as {
          scrollSpeed?: number;
          stepDelay?: number;
          captureScreenshots?: boolean;
          recordVideo?: boolean;
        };

        const frames: ScrollFrame[] = [];

        // Get total scroll height
        const totalHeight = await page.evaluate(
          () => document.documentElement.scrollHeight - window.innerHeight
        );

        let currentScroll = 0;
        let frameIndex = 0;

        while (currentScroll < totalHeight) {
          // Scroll to position
          await page.evaluate((y) => window.scrollTo(0, y), currentScroll);
          await page.waitForTimeout(stepDelay);

          // Capture animation state
          const frameData: ScrollFrame = await page.evaluate(() => {
            const getActiveAnimations = () => {
              const animations: AnimationInfo[] = [];

              // Check for GSAP
              const gsap = (window as unknown as Record<string, unknown>).gsap as Record<string, unknown> | undefined;
              if (gsap && typeof gsap.globalTimeline === "object") {
                const timeline = gsap.globalTimeline as { getChildren?: () => Array<Record<string, unknown>> };
                if (timeline.getChildren) {
                  const children = timeline.getChildren();
                  children.forEach((tween) => {
                    if (tween && typeof tween.isActive === "function" && tween.isActive()) {
                      const targets = typeof tween.targets === "function" ? tween.targets() : [];
                      targets.forEach((target: Element) => {
                        if (target instanceof Element) {
                          animations.push({
                            selector: getSelector(target),
                            properties: getAnimatedProperties(target),
                            gsapData: {
                              duration: typeof tween.duration === "function" ? tween.duration() : 0,
                              ease: (tween.vars as Record<string, unknown>)?.ease as string || "power1.out",
                            },
                          });
                        }
                      });
                    }
                  });
                }
              }

              // Check CSS animations
              document.querySelectorAll("*").forEach((el) => {
                const style = getComputedStyle(el);
                if (style.animationName !== "none" || style.transform !== "none") {
                  const existing = animations.find((a) => a.selector === getSelector(el));
                  if (!existing) {
                    animations.push({
                      selector: getSelector(el),
                      properties: {
                        transform: style.transform,
                        opacity: style.opacity,
                        animationName: style.animationName,
                      },
                    });
                  }
                }
              });

              return animations;
            };

            const getSelector = (el: Element): string => {
              if (el.id) return `#${el.id}`;
              if (el.className && typeof el.className === "string") {
                const classes = el.className.trim().split(/\s+/).slice(0, 2).join(".");
                if (classes) return `${el.tagName.toLowerCase()}.${classes}`;
              }
              return el.tagName.toLowerCase();
            };

            const getAnimatedProperties = (el: Element): Record<string, string> => {
              const style = getComputedStyle(el);
              return {
                transform: style.transform,
                opacity: style.opacity,
                visibility: style.visibility,
                top: style.top,
                left: style.left,
              };
            };

            return {
              scrollY: window.scrollY,
              scrollPercent: (window.scrollY / (document.documentElement.scrollHeight - window.innerHeight)) * 100,
              timestamp: Date.now(),
              activeAnimations: getActiveAnimations(),
              visibleElements: [],
              screenshotPath: undefined as string | undefined,
            };
          });

          // Capture screenshot at key positions
          if (captureScreenshots && frameIndex % 10 === 0) {
            const screenshotPathValue = path.join(
              outputDir,
              `frame-${frameIndex.toString().padStart(4, "0")}.png`
            );
            await page.screenshot({ path: screenshotPathValue });
            frameData.screenshotPath = screenshotPathValue;
          }

          frames.push(frameData);
          currentScroll += scrollSpeed;
          frameIndex++;
        }

        // Scroll back to top
        await page.evaluate(() => window.scrollTo(0, 0));

        currentAnalysis.frames = frames;

        return {
          content: [
            {
              type: "text",
              text: `Scroll recording complete.\nFrames captured: ${frames.length}\nAnimations detected: ${frames.reduce((acc, f) => acc + f.activeAnimations.length, 0)}\nScreenshots saved: ${frames.filter((f) => f.screenshotPath).length}`,
            },
          ],
        };
      }

      case "extract_animation_code": {
        if (!page || !currentAnalysis) {
          throw new Error("No page open. Use open_page first.");
        }

        const { includeExternalScripts = true } = args as {
          includeExternalScripts?: boolean;
        };

        // Extract inline scripts
        const inlineScripts = await page.evaluate(() => {
          const scripts: string[] = [];
          document.querySelectorAll("script:not([src])").forEach((script) => {
            if (script.textContent) {
              scripts.push(script.textContent);
            }
          });
          return scripts;
        });

        // Extract external script URLs
        const externalScriptUrls = await page.evaluate(() => {
          const urls: string[] = [];
          document.querySelectorAll("script[src]").forEach((script) => {
            urls.push((script as HTMLScriptElement).src);
          });
          return urls;
        });

        const gsapPatterns = [
          /gsap\.(to|from|fromTo|set|timeline)\s*\([^)]*\)/g,
          /ScrollTrigger\.(create|batch|defaults)\s*\([^)]*\)/g,
          /\.to\s*\(\s*["'][^"']+["']\s*,\s*\{[^}]*\}\s*\)/g,
          /scrollTrigger\s*:\s*\{[^}]*\}/g,
          /timeline\s*\(\s*\{[^}]*\}\s*\)/g,
        ];

        const lenisPatterns = [
          /new\s+Lenis\s*\([^)]*\)/g,
          /lenis\.(on|off|scrollTo|raf)\s*\([^)]*\)/g,
        ];

        const gsapCode: string[] = [];
        const lenisCode: string[] = [];

        // Analyze inline scripts
        for (const script of inlineScripts) {
          for (const pattern of gsapPatterns) {
            const matches = script.match(pattern);
            if (matches) {
              gsapCode.push(...matches);
            }
          }
          for (const pattern of lenisPatterns) {
            const matches = script.match(pattern);
            if (matches) {
              lenisCode.push(...matches);
            }
          }
        }

        // Fetch and analyze external scripts if requested
        if (includeExternalScripts) {
          for (const url of externalScriptUrls) {
            // Skip common library CDNs
            if (
              url.includes("gsap") ||
              url.includes("scrolltrigger") ||
              url.includes("lenis") ||
              url.includes("cdn")
            ) {
              continue;
            }

            try {
              const response = await page.evaluate(async (scriptUrl) => {
                try {
                  const res = await fetch(scriptUrl);
                  return await res.text();
                } catch {
                  return null;
                }
              }, url);

              if (response) {
                for (const pattern of gsapPatterns) {
                  const matches = response.match(pattern);
                  if (matches) {
                    gsapCode.push(...matches.map((m) => `// From: ${url}\n${m}`));
                  }
                }
                for (const pattern of lenisPatterns) {
                  const matches = response.match(pattern);
                  if (matches) {
                    lenisCode.push(...matches.map((m) => `// From: ${url}\n${m}`));
                  }
                }
              }
            } catch {
              // Skip failed fetches
            }
          }
        }

        currentAnalysis.gsapCode = [...new Set(gsapCode)];
        currentAnalysis.lenisCode = [...new Set(lenisCode)];

        return {
          content: [
            {
              type: "text",
              text: `Animation code extracted:\n\nGSAP code snippets found: ${gsapCode.length}\nLenis code snippets found: ${lenisCode.length}\n\n--- GSAP Code ---\n${gsapCode.slice(0, 10).join("\n\n")}\n${gsapCode.length > 10 ? `\n... and ${gsapCode.length - 10} more` : ""}\n\n--- Lenis Code ---\n${lenisCode.slice(0, 5).join("\n\n")}\n${lenisCode.length > 5 ? `\n... and ${lenisCode.length - 5} more` : ""}`,
            },
          ],
        };
      }

      case "interact_with_page": {
        if (!page || !currentAnalysis) {
          throw new Error("No page open. Use open_page first.");
        }

        const { action, selector, value, waitAfter = 1000 } = args as {
          action: "click" | "hover" | "scroll_to" | "type";
          selector: string;
          value?: string;
          waitAfter?: number;
        };

        const element = await page.$(selector);
        if (!element) {
          throw new Error(`Element not found: ${selector}`);
        }

        const interaction: InteractionEvent = {
          type: action === "scroll_to" ? "scroll" : action === "hover" ? "hover" : "click",
          timestamp: Date.now(),
          target: selector,
        };

        switch (action) {
          case "click":
            await element.click();
            break;
          case "hover":
            await element.hover();
            break;
          case "scroll_to":
            await element.scrollIntoViewIfNeeded();
            break;
          case "type":
            if (!value) throw new Error("Value required for type action");
            await element.type(value);
            break;
        }

        await page.waitForTimeout(waitAfter);

        // Capture position
        const box = await element.boundingBox();
        if (box) {
          interaction.x = box.x + box.width / 2;
          interaction.y = box.y + box.height / 2;
        }

        currentAnalysis.interactions.push(interaction);

        return {
          content: [
            {
              type: "text",
              text: `Interaction completed: ${action} on ${selector}`,
            },
          ],
        };
      }

      case "get_element_animations": {
        if (!page) {
          throw new Error("No page open. Use open_page first.");
        }

        const { selector } = args as { selector: string };

        const animationData = await page.evaluate((sel) => {
          const element = document.querySelector(sel);
          if (!element) return null;

          const result: Record<string, unknown> = {
            selector: sel,
            computedStyle: {},
            gsapTweens: [],
            scrollTriggers: [],
          };

          // Get computed style
          const style = getComputedStyle(element);
          result.computedStyle = {
            transform: style.transform,
            opacity: style.opacity,
            visibility: style.visibility,
            position: style.position,
            willChange: style.willChange,
          };

          // Check GSAP
          const gsap = (window as unknown as Record<string, unknown>).gsap as Record<string, unknown> | undefined;
          if (gsap && typeof gsap.getTweensOf === "function") {
            const tweens = gsap.getTweensOf(element) as Array<Record<string, unknown>>;
            result.gsapTweens = tweens.map((t) => ({
              duration: typeof t.duration === "function" ? t.duration() : 0,
              progress: typeof t.progress === "function" ? t.progress() : 0,
              vars: t.vars || {},
            }));
          }

          // Check ScrollTrigger
          const ScrollTrigger = (window as unknown as Record<string, unknown>).ScrollTrigger as Record<string, unknown> | undefined;
          if (ScrollTrigger && typeof ScrollTrigger.getAll === "function") {
            const triggers = ScrollTrigger.getAll() as Array<Record<string, unknown>>;
            triggers.forEach((st) => {
              if (st.trigger === element || st.pin === element) {
                (result.scrollTriggers as Array<Record<string, unknown>>).push({
                  start: st.start,
                  end: st.end,
                  scrub: st.scrub,
                  pin: st.pin,
                  progress: typeof st.progress === "number" ? st.progress : 0,
                });
              }
            });
          }

          return result;
        }, selector);

        if (!animationData) {
          throw new Error(`Element not found: ${selector}`);
        }

        return {
          content: [
            {
              type: "text",
              text: JSON.stringify(animationData, null, 2),
            },
          ],
        };
      }

      case "capture_current_state": {
        if (!page) {
          throw new Error("No page open. Use open_page first.");
        }

        const { filename } = args as { filename?: string };
        const screenshotName =
          filename || `capture-${Date.now()}.png`;
        const screenshotPath = path.join(outputDir, screenshotName);

        await page.screenshot({ path: screenshotPath, fullPage: false });

        const state = await page.evaluate(() => ({
          scrollY: window.scrollY,
          scrollPercent:
            (window.scrollY /
              (document.documentElement.scrollHeight - window.innerHeight)) *
            100,
        }));

        return {
          content: [
            {
              type: "text",
              text: `Screenshot saved: ${screenshotPath}\nScroll position: ${state.scrollY}px (${state.scrollPercent.toFixed(1)}%)`,
            },
          ],
        };
      }

      case "get_scroll_triggers": {
        if (!page) {
          throw new Error("No page open. Use open_page first.");
        }

        const triggers = await page.evaluate(() => {
          const ScrollTrigger = (window as unknown as Record<string, unknown>).ScrollTrigger as Record<string, unknown> | undefined;
          if (!ScrollTrigger || typeof ScrollTrigger.getAll !== "function") {
            return [];
          }

          const allTriggers = ScrollTrigger.getAll() as Array<Record<string, unknown>>;
          return allTriggers.map((st) => {
            const trigger = st.trigger as Element | undefined;
            return {
              trigger: trigger
                ? trigger.id || trigger.className || trigger.tagName
                : "unknown",
              start: st.start,
              end: st.end,
              scrub: st.scrub,
              pin: !!st.pin,
              progress: st.progress,
            };
          });
        });

        if (currentAnalysis) {
          currentAnalysis.scrollTriggers = triggers as ScrollTriggerData[];
        }

        return {
          content: [
            {
              type: "text",
              text: `ScrollTriggers found: ${triggers.length}\n\n${JSON.stringify(triggers, null, 2)}`,
            },
          ],
        };
      }

      case "analyze_lenis": {
        if (!page) {
          throw new Error("No page open. Use open_page first.");
        }

        const lenisData = await page.evaluate(() => {
          // Try to find Lenis instance
          const win = window as unknown as Record<string, unknown>;
          const lenis =
            win.lenis ||
            win.Lenis ||
            win.__lenis ||
            (win.__scrollAnalyzer as Record<string, unknown>)?.lenisInstance;

          if (!lenis) {
            return { found: false };
          }

          const lenisObj = lenis as Record<string, unknown>;
          return {
            found: true,
            options: {
              duration: lenisObj.duration,
              easing: lenisObj.easing?.toString(),
              orientation: lenisObj.orientation,
              gestureOrientation: lenisObj.gestureOrientation,
              smoothWheel: lenisObj.smoothWheel,
              wheelMultiplier: lenisObj.wheelMultiplier,
              touchMultiplier: lenisObj.touchMultiplier,
              infinite: lenisObj.infinite,
            },
            state: {
              scroll: lenisObj.scroll,
              velocity: lenisObj.velocity,
              isScrolling: lenisObj.isScrolling,
            },
          };
        });

        return {
          content: [
            {
              type: "text",
              text: lenisData.found
                ? `Lenis instance found!\n\nOptions:\n${JSON.stringify(lenisData.options, null, 2)}\n\nCurrent State:\n${JSON.stringify(lenisData.state, null, 2)}`
                : "No Lenis instance found on the page.",
            },
          ],
        };
      }

      case "generate_report": {
        if (!currentAnalysis) {
          throw new Error("No analysis data. Run scroll_and_record first.");
        }

        const { format = "markdown" } = args as {
          format?: "json" | "markdown" | "html";
        };

        let report: string;
        let filename: string;

        switch (format) {
          case "json":
            report = JSON.stringify(currentAnalysis, null, 2);
            filename = `analysis-${Date.now()}.json`;
            break;

          case "html":
            report = generateHTMLReport(currentAnalysis);
            filename = `analysis-${Date.now()}.html`;
            break;

          case "markdown":
          default:
            report = generateMarkdownReport(currentAnalysis);
            filename = `analysis-${Date.now()}.md`;
        }

        const reportPath = path.join(outputDir, filename);
        fs.writeFileSync(reportPath, report);

        return {
          content: [
            {
              type: "text",
              text: `Report generated: ${reportPath}\n\n${format === "json" ? "JSON data saved." : report.slice(0, 2000)}${report.length > 2000 ? "\n\n... (truncated)" : ""}`,
            },
          ],
        };
      }

      case "close_browser": {
        if (context) {
          await context.close();
        }
        if (browser) {
          await browser.close();
        }
        browser = null;
        context = null;
        page = null;

        return {
          content: [
            {
              type: "text",
              text: "Browser closed and resources cleaned up.",
            },
          ],
        };
      }

      case "deep_script_analysis": {
        if (!page) {
          throw new Error("No page open. Use open_page first.");
        }

        const { includeMinified = false } = args as { includeMinified?: boolean };

        const analysisResult = await page.evaluate((analyzeMinified) => {
          const results: {
            gsapTimelines: Array<Record<string, unknown>>;
            scrollTriggerConfigs: Array<Record<string, unknown>>;
            lenisConfig: Record<string, unknown> | null;
            tweenCalls: string[];
            animationPatterns: string[];
          } = {
            gsapTimelines: [],
            scrollTriggerConfigs: [],
            lenisConfig: null,
            tweenCalls: [],
            animationPatterns: [],
          };

          // Extract all script contents
          const scripts: string[] = [];
          document.querySelectorAll("script:not([src])").forEach((s) => {
            if (s.textContent) scripts.push(s.textContent);
          });

          // Analyze scripts for patterns
          const gsapTimelinePattern = /(?:gsap\.timeline|new\s+gsap\.core\.Timeline)\s*\(\s*(\{[^}]*\})?\s*\)/g;
          const scrollTriggerPattern = /ScrollTrigger\.create\s*\(\s*(\{[\s\S]*?\})\s*\)|scrollTrigger\s*:\s*(\{[\s\S]*?\})/g;
          const tweenPattern = /gsap\.(to|from|fromTo|set)\s*\(\s*(['"`][^'"`]+['"`]|[^,]+)\s*,\s*\{([^}]+)\}/g;
          const lenisPattern = /new\s+Lenis\s*\(\s*(\{[\s\S]*?\})\s*\)/g;

          for (const script of scripts) {
            // Skip minified unless requested
            if (!analyzeMinified && script.length > 10000 && !script.includes("\n")) {
              continue;
            }

            // Find timelines
            let match;
            while ((match = gsapTimelinePattern.exec(script)) !== null) {
              results.gsapTimelines.push({
                config: match[1] || "{}",
                context: script.slice(Math.max(0, match.index - 50), match.index + match[0].length + 100),
              });
            }

            // Find ScrollTrigger configs
            while ((match = scrollTriggerPattern.exec(script)) !== null) {
              results.scrollTriggerConfigs.push({
                config: match[1] || match[2],
                context: script.slice(Math.max(0, match.index - 30), match.index + match[0].length + 50),
              });
            }

            // Find tween calls
            while ((match = tweenPattern.exec(script)) !== null) {
              results.tweenCalls.push(match[0]);
            }

            // Find Lenis config
            while ((match = lenisPattern.exec(script)) !== null) {
              try {
                results.lenisConfig = { raw: match[1] };
              } catch {
                results.lenisConfig = { raw: match[1] };
              }
            }
          }

          // Check runtime GSAP state
          const gsap = (window as unknown as Record<string, unknown>).gsap;
          if (gsap && typeof gsap === "object") {
            const gsapObj = gsap as Record<string, unknown>;
            if (gsapObj.globalTimeline && typeof gsapObj.globalTimeline === "object") {
              const timeline = gsapObj.globalTimeline as { getChildren?: () => unknown[] };
              if (timeline.getChildren) {
                results.animationPatterns.push(`Active GSAP timeline with ${timeline.getChildren().length} children`);
              }
            }
          }

          // Check runtime ScrollTrigger state
          const ST = (window as unknown as Record<string, unknown>).ScrollTrigger;
          if (ST && typeof ST === "object") {
            const stObj = ST as { getAll?: () => unknown[] };
            if (stObj.getAll) {
              results.animationPatterns.push(`${stObj.getAll().length} active ScrollTrigger instances`);
            }
          }

          return results;
        }, includeMinified);

        return {
          content: [
            {
              type: "text",
              text: `Deep Script Analysis Complete:

GSAP Timelines Found: ${analysisResult.gsapTimelines.length}
${analysisResult.gsapTimelines.map((t, i) => `  ${i + 1}. ${(t.config as string).slice(0, 100)}`).join("\n")}

ScrollTrigger Configs Found: ${analysisResult.scrollTriggerConfigs.length}
${analysisResult.scrollTriggerConfigs.slice(0, 5).map((c, i) => `  ${i + 1}. ${(c.config as string).slice(0, 150)}`).join("\n")}

Tween Calls Found: ${analysisResult.tweenCalls.length}
${analysisResult.tweenCalls.slice(0, 10).map((t, i) => `  ${i + 1}. ${t.slice(0, 100)}`).join("\n")}

Lenis Config: ${analysisResult.lenisConfig ? JSON.stringify(analysisResult.lenisConfig) : "Not found"}

Runtime Patterns: ${analysisResult.animationPatterns.join(", ") || "None detected"}`,
            },
          ],
        };
      }

      case "watch_element": {
        if (!page) {
          throw new Error("No page open. Use open_page first.");
        }

        const { selector, duration = 5000, scrollThrough = true } = args as {
          selector: string;
          duration?: number;
          scrollThrough?: boolean;
        };

        const changes: Array<{ scrollY: number; styles: Record<string, string> }> = [];

        // Set up mutation observer and style tracking
        await page.evaluate((sel) => {
          const el = document.querySelector(sel);
          if (!el) return;

          (window as unknown as Record<string, unknown>).__watchedChanges = [];

          const captureStyles = () => {
            const style = getComputedStyle(el);
            return {
              scrollY: window.scrollY,
              styles: {
                transform: style.transform,
                opacity: style.opacity,
                visibility: style.visibility,
                top: style.top,
                left: style.left,
                width: style.width,
                height: style.height,
                scale: style.scale,
                rotate: style.rotate,
                translate: style.translate,
                clipPath: style.clipPath,
                filter: style.filter,
              },
            };
          };

          // Capture initial
          ((window as unknown as Record<string, unknown>).__watchedChanges as unknown[]).push(captureStyles());

          // Set up scroll listener
          const scrollHandler = () => {
            ((window as unknown as Record<string, unknown>).__watchedChanges as unknown[]).push(captureStyles());
          };
          window.addEventListener("scroll", scrollHandler);
          (window as unknown as Record<string, unknown>).__scrollHandler = scrollHandler;
        }, selector);

        if (scrollThrough) {
          const totalHeight = await page.evaluate(
            () => document.documentElement.scrollHeight - window.innerHeight
          );
          const steps = 20;
          const stepSize = totalHeight / steps;

          for (let i = 0; i <= steps; i++) {
            await page.evaluate((y) => window.scrollTo(0, y), i * stepSize);
            await page.waitForTimeout(duration / steps);
          }

          // Scroll back
          await page.evaluate(() => window.scrollTo(0, 0));
        } else {
          await page.waitForTimeout(duration);
        }

        // Collect results
        const watchedChanges = await page.evaluate(() => {
          window.removeEventListener(
            "scroll",
            (window as unknown as Record<string, unknown>).__scrollHandler as EventListener
          );
          return (window as unknown as Record<string, unknown>).__watchedChanges;
        });

        // Find significant changes
        const significantChanges: Array<{
          scrollY: number;
          property: string;
          from: string;
          to: string;
        }> = [];

        const changesArray = watchedChanges as Array<{ scrollY: number; styles: Record<string, string> }>;
        for (let i = 1; i < changesArray.length; i++) {
          const prev = changesArray[i - 1];
          const curr = changesArray[i];
          for (const prop of Object.keys(curr.styles)) {
            if (prev.styles[prop] !== curr.styles[prop]) {
              significantChanges.push({
                scrollY: curr.scrollY,
                property: prop,
                from: prev.styles[prop],
                to: curr.styles[prop],
              });
            }
          }
        }

        return {
          content: [
            {
              type: "text",
              text: `Element Watch Complete: ${selector}

Total captures: ${changesArray.length}
Significant style changes: ${significantChanges.length}

Changes detected:
${significantChanges
  .slice(0, 30)
  .map((c) => `  At ${c.scrollY}px: ${c.property} changed from "${c.from}" to "${c.to}"`)
  .join("\n")}
${significantChanges.length > 30 ? `\n  ... and ${significantChanges.length - 30} more` : ""}`,
            },
          ],
        };
      }

      case "get_animation_css": {
        if (!page) {
          throw new Error("No page open. Use open_page first.");
        }

        const cssAnimations = await page.evaluate(() => {
          const results: {
            keyframes: Array<{ name: string; rules: string }>;
            animatedElements: Array<{ selector: string; animation: string }>;
            transitions: Array<{ selector: string; transition: string }>;
          } = {
            keyframes: [],
            animatedElements: [],
            transitions: [],
          };

          // Extract keyframes from stylesheets
          for (const sheet of Array.from(document.styleSheets)) {
            try {
              for (const rule of Array.from(sheet.cssRules || [])) {
                if (rule instanceof CSSKeyframesRule) {
                  let rulesText = "";
                  for (const keyframe of Array.from(rule.cssRules)) {
                    rulesText += `  ${(keyframe as CSSKeyframeRule).keyText} { ${keyframe.cssText} }\n`;
                  }
                  results.keyframes.push({
                    name: rule.name,
                    rules: rulesText,
                  });
                }
              }
            } catch {
              // Cross-origin stylesheet, skip
            }
          }

          // Find elements with animations
          document.querySelectorAll("*").forEach((el) => {
            const style = getComputedStyle(el);
            if (style.animationName && style.animationName !== "none") {
              const selector = el.id
                ? `#${el.id}`
                : el.className && typeof el.className === "string"
                  ? `.${el.className.split(" ")[0]}`
                  : el.tagName.toLowerCase();
              results.animatedElements.push({
                selector,
                animation: `${style.animationName} ${style.animationDuration} ${style.animationTimingFunction}`,
              });
            }
            if (style.transition && style.transition !== "all 0s ease 0s") {
              const selector = el.id
                ? `#${el.id}`
                : el.className && typeof el.className === "string"
                  ? `.${el.className.split(" ")[0]}`
                  : el.tagName.toLowerCase();
              results.transitions.push({
                selector,
                transition: style.transition,
              });
            }
          });

          return results;
        });

        return {
          content: [
            {
              type: "text",
              text: `CSS Animation Analysis:

Keyframes Found: ${cssAnimations.keyframes.length}
${cssAnimations.keyframes.map((k) => `@keyframes ${k.name} {\n${k.rules}}`).join("\n\n")}

Elements with CSS Animations: ${cssAnimations.animatedElements.length}
${cssAnimations.animatedElements.map((e) => `  ${e.selector}: ${e.animation}`).join("\n")}

Elements with Transitions: ${cssAnimations.transitions.length}
${cssAnimations.transitions.slice(0, 20).map((e) => `  ${e.selector}: ${e.transition}`).join("\n")}`,
            },
          ],
        };
      }

      case "trace_animation_execution": {
        if (!page) {
          throw new Error("No page open. Use open_page first.");
        }

        const { scrollRange = { start: 0, end: 100 } } = args as {
          scrollRange?: { start: number; end: number };
        };

        // Inject GSAP call tracer
        await page.evaluate(() => {
          (window as unknown as Record<string, unknown>).__gsapTraces = [];

          const gsap = (window as unknown as Record<string, unknown>).gsap as Record<string, unknown> | undefined;
          if (gsap) {
            const methods = ["to", "from", "fromTo", "set"] as const;
            methods.forEach((method) => {
              const original = gsap[method] as (...args: unknown[]) => unknown;
              if (typeof original === "function") {
                gsap[method] = function (...args: unknown[]) {
                  ((window as unknown as Record<string, unknown>).__gsapTraces as unknown[]).push({
                    method,
                    target: String(args[0]),
                    vars: JSON.stringify(args[1] || {}),
                    scrollY: window.scrollY,
                    timestamp: Date.now(),
                  });
                  return original.apply(gsap, args);
                };
              }
            });
          }
        });

        // Scroll through the range
        const totalHeight = await page.evaluate(
          () => document.documentElement.scrollHeight - window.innerHeight
        );
        const startY = (scrollRange.start / 100) * totalHeight;
        const endY = (scrollRange.end / 100) * totalHeight;

        const steps = 50;
        const stepSize = (endY - startY) / steps;

        for (let i = 0; i <= steps; i++) {
          await page.evaluate((y) => window.scrollTo(0, y), startY + i * stepSize);
          await page.waitForTimeout(50);
        }

        // Collect traces
        const traces = await page.evaluate(
          () => (window as unknown as Record<string, unknown>).__gsapTraces as Array<Record<string, unknown>>
        );

        // Scroll back
        await page.evaluate(() => window.scrollTo(0, 0));

        return {
          content: [
            {
              type: "text",
              text: `Animation Execution Trace (${scrollRange.start}% - ${scrollRange.end}%):

GSAP Calls Captured: ${traces.length}

${traces
  .slice(0, 30)
  .map(
    (t) =>
      `  gsap.${t.method}("${t.target}", ${(t.vars as string).slice(0, 80)}) @ ${t.scrollY}px`
  )
  .join("\n")}
${traces.length > 30 ? `\n  ... and ${traces.length - 30} more calls` : ""}`,
            },
          ],
        };
      }

      case "export_replicable_code": {
        if (!page || !currentAnalysis) {
          throw new Error("No page open and analyzed. Use open_page and scroll_and_record first.");
        }

        const { targetElement = "all", framework = "vanilla" } = args as {
          targetElement?: string;
          framework?: "vanilla" | "react" | "vue";
        };

        // Gather all the analysis data
        const elementData =
          targetElement !== "all"
            ? await page.evaluate((sel) => {
                const el = document.querySelector(sel);
                if (!el) return null;
                return {
                  tagName: el.tagName.toLowerCase(),
                  className: el.className,
                  id: el.id,
                  innerHTML: el.innerHTML.slice(0, 500),
                };
              }, targetElement)
            : null;

        // Generate code based on framework
        let code: string;

        if (framework === "vanilla") {
          code = `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>Replicated Animation</title>
  <script src="https://cdnjs.cloudflare.com/ajax/libs/gsap/3.12.2/gsap.min.js"><\/script>
  <script src="https://cdnjs.cloudflare.com/ajax/libs/gsap/3.12.2/ScrollTrigger.min.js"><\/script>
  ${currentAnalysis.lenisCode.length > 0 ? '<script src="https://unpkg.com/@studio-freight/lenis@1.0.27/dist/lenis.min.js"><\\/script>' : ""}
  <style>
    * { margin: 0; padding: 0; box-sizing: border-box; }
    body { min-height: 300vh; }
    .animated-element {
      width: 200px;
      height: 200px;
      background: #3498db;
      margin: 50vh auto;
    }
  </style>
</head>
<body>
  <div class="animated-element"></div>

  <script>
    gsap.registerPlugin(ScrollTrigger);

    ${currentAnalysis.lenisCode.length > 0 ? `// Lenis smooth scroll
    const lenis = ${currentAnalysis.lenisCode[0] || "new Lenis()"};
    lenis.on('scroll', ScrollTrigger.update);
    gsap.ticker.add((time) => { lenis.raf(time * 1000); });
    gsap.ticker.lagSmoothing(0);` : ""}

    // Extracted animations
    ${currentAnalysis.gsapCode.slice(0, 10).join("\n\n    ")}
  <\/script>
</body>
</html>`;
        } else if (framework === "react") {
          code = `import { useEffect, useRef } from 'react';
import gsap from 'gsap';
import { ScrollTrigger } from 'gsap/ScrollTrigger';
${currentAnalysis.lenisCode.length > 0 ? "import Lenis from '@studio-freight/lenis';" : ""}

gsap.registerPlugin(ScrollTrigger);

export default function AnimatedComponent() {
  const containerRef = useRef(null);
  ${currentAnalysis.lenisCode.length > 0 ? "const lenisRef = useRef(null);" : ""}

  useEffect(() => {
    const ctx = gsap.context(() => {
      ${currentAnalysis.lenisCode.length > 0 ? `// Lenis smooth scroll
      lenisRef.current = ${currentAnalysis.lenisCode[0] || "new Lenis()"};
      lenisRef.current.on('scroll', ScrollTrigger.update);
      gsap.ticker.add((time) => { lenisRef.current.raf(time * 1000); });` : ""}

      // Extracted animations
      ${currentAnalysis.gsapCode.slice(0, 10).join("\n      ")}
    }, containerRef);

    return () => {
      ctx.revert();
      ${currentAnalysis.lenisCode.length > 0 ? "lenisRef.current?.destroy();" : ""}
    };
  }, []);

  return (
    <div ref={containerRef} style={{ minHeight: '300vh' }}>
      <div className="animated-element" style={{
        width: 200,
        height: 200,
        background: '#3498db',
        margin: '50vh auto'
      }} />
    </div>
  );
}`;
        } else {
          code = `<template>
  <div ref="container" style="min-height: 300vh">
    <div class="animated-element" />
  </div>
</template>

<script setup>
import { ref, onMounted, onUnmounted } from 'vue';
import gsap from 'gsap';
import { ScrollTrigger } from 'gsap/ScrollTrigger';
${currentAnalysis.lenisCode.length > 0 ? "import Lenis from '@studio-freight/lenis';" : ""}

gsap.registerPlugin(ScrollTrigger);

const container = ref(null);
${currentAnalysis.lenisCode.length > 0 ? "let lenis = null;" : ""}
let ctx = null;

onMounted(() => {
  ctx = gsap.context(() => {
    ${currentAnalysis.lenisCode.length > 0 ? `// Lenis smooth scroll
    lenis = ${currentAnalysis.lenisCode[0] || "new Lenis()"};
    lenis.on('scroll', ScrollTrigger.update);
    gsap.ticker.add((time) => { lenis.raf(time * 1000); });` : ""}

    // Extracted animations
    ${currentAnalysis.gsapCode.slice(0, 10).join("\n    ")}
  }, container.value);
});

onUnmounted(() => {
  ctx?.revert();
  ${currentAnalysis.lenisCode.length > 0 ? "lenis?.destroy();" : ""}
});
</script>

<style scoped>
.animated-element {
  width: 200px;
  height: 200px;
  background: #3498db;
  margin: 50vh auto;
}
</style>`;
        }

        // Save the file
        const ext = framework === "vanilla" ? "html" : framework === "react" ? "jsx" : "vue";
        const filename = `replicated-animation.${ext}`;
        const filePath = path.join(outputDir, filename);
        fs.writeFileSync(filePath, code);

        return {
          content: [
            {
              type: "text",
              text: `Replicable code generated and saved to: ${filePath}

Framework: ${framework}
${elementData ? `Target element: ${targetElement}` : "All animations included"}

GSAP code snippets included: ${Math.min(currentAnalysis.gsapCode.length, 10)}
Lenis integration: ${currentAnalysis.lenisCode.length > 0 ? "Yes" : "No"}

Preview of generated code:
\`\`\`${ext}
${code.slice(0, 1500)}${code.length > 1500 ? "\n... (truncated)" : ""}
\`\`\``,
            },
          ],
        };
      }

      default:
        throw new Error(`Unknown tool: ${name}`);
    }
  } catch (error) {
    return {
      content: [
        {
          type: "text",
          text: `Error: ${error instanceof Error ? error.message : String(error)}`,
        },
      ],
      isError: true,
    };
  }
});

function generateMarkdownReport(analysis: AnalysisResult): string {
  return `# Scroll Animation Analysis Report

## Page Information
- **URL:** ${analysis.url}
- **Total Height:** ${analysis.totalHeight}px
- **Viewport Height:** ${analysis.viewportHeight}px

## Summary
- **Scroll Frames Captured:** ${analysis.frames.length}
- **GSAP Code Snippets:** ${analysis.gsapCode.length}
- **Lenis Code Snippets:** ${analysis.lenisCode.length}
- **ScrollTriggers Found:** ${analysis.scrollTriggers.length}
- **Interactions Recorded:** ${analysis.interactions.length}

## GSAP Code Found
\`\`\`javascript
${analysis.gsapCode.join("\n\n")}
\`\`\`

## Lenis Code Found
\`\`\`javascript
${analysis.lenisCode.join("\n\n")}
\`\`\`

## ScrollTrigger Configurations
${analysis.scrollTriggers
  .map(
    (st, i) => `
### ScrollTrigger ${i + 1}
- **Trigger:** ${st.trigger}
- **Start:** ${st.start}
- **End:** ${st.end}
- **Scrub:** ${st.scrub}
- **Pin:** ${st.pin}
`
  )
  .join("")}

## Animation Timeline
${analysis.frames
  .filter((f) => f.activeAnimations.length > 0)
  .slice(0, 20)
  .map(
    (f) => `
### At ${f.scrollPercent.toFixed(1)}% scroll (${f.scrollY}px)
${f.activeAnimations.map((a) => `- ${a.selector}: ${JSON.stringify(a.properties)}`).join("\n")}
`
  )
  .join("")}

## Interactions
${analysis.interactions
  .map(
    (i) =>
      `- ${i.type} on ${i.target} at (${i.x?.toFixed(0)}, ${i.y?.toFixed(0)})`
  )
  .join("\n")}
`;
}

function generateHTMLReport(analysis: AnalysisResult): string {
  return `<!DOCTYPE html>
<html>
<head>
  <title>Scroll Animation Analysis - ${analysis.url}</title>
  <style>
    body { font-family: system-ui, sans-serif; max-width: 1200px; margin: 0 auto; padding: 20px; }
    h1 { color: #333; }
    h2 { color: #666; border-bottom: 2px solid #eee; padding-bottom: 10px; }
    pre { background: #f5f5f5; padding: 15px; border-radius: 8px; overflow-x: auto; }
    .card { background: #fff; border: 1px solid #ddd; border-radius: 8px; padding: 20px; margin: 15px 0; }
    .stat { display: inline-block; padding: 10px 20px; background: #f0f0f0; border-radius: 4px; margin: 5px; }
    .timeline { border-left: 3px solid #007bff; padding-left: 20px; }
    .timeline-item { margin: 15px 0; padding: 10px; background: #f9f9f9; border-radius: 4px; }
  </style>
</head>
<body>
  <h1>Scroll Animation Analysis</h1>
  <div class="card">
    <h2>Page Information</h2>
    <p><strong>URL:</strong> <a href="${analysis.url}">${analysis.url}</a></p>
    <p><strong>Total Height:</strong> ${analysis.totalHeight}px</p>
    <p><strong>Viewport Height:</strong> ${analysis.viewportHeight}px</p>
  </div>

  <div class="card">
    <h2>Summary</h2>
    <div class="stat">Frames: ${analysis.frames.length}</div>
    <div class="stat">GSAP Snippets: ${analysis.gsapCode.length}</div>
    <div class="stat">Lenis Snippets: ${analysis.lenisCode.length}</div>
    <div class="stat">ScrollTriggers: ${analysis.scrollTriggers.length}</div>
    <div class="stat">Interactions: ${analysis.interactions.length}</div>
  </div>

  <div class="card">
    <h2>GSAP Code</h2>
    <pre>${escapeHtml(analysis.gsapCode.join("\n\n"))}</pre>
  </div>

  <div class="card">
    <h2>Lenis Code</h2>
    <pre>${escapeHtml(analysis.lenisCode.join("\n\n"))}</pre>
  </div>

  <div class="card">
    <h2>Animation Timeline</h2>
    <div class="timeline">
      ${analysis.frames
        .filter((f) => f.activeAnimations.length > 0)
        .slice(0, 20)
        .map(
          (f) => `
        <div class="timeline-item">
          <strong>${f.scrollPercent.toFixed(1)}% (${f.scrollY}px)</strong>
          <ul>
            ${f.activeAnimations.map((a) => `<li>${escapeHtml(a.selector)}</li>`).join("")}
          </ul>
        </div>
      `
        )
        .join("")}
    </div>
  </div>
</body>
</html>`;
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#039;");
}

// Start the server
async function main() {
  const transport = new StdioServerTransport();
  await server.connect(transport);
  console.error("MCP Scroll Analyzer server running...");
}

main().catch(console.error);
