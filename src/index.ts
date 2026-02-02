#!/usr/bin/env node

/**
 * MCP Scroll Animation Analyzer
 *
 * A Model Context Protocol server that uses Playwright to analyze
 * scroll-triggered animations on any webpage.
 *
 * Key capabilities:
 * - Open any webpage in a real browser (Playwright)
 * - Scroll through and record scroll-triggered animations
 * - Extract GSAP/Lenis code using AST parsing
 * - Capture screenshots and video
 * - Generate reports and replicable code
 */

import { Server } from '@modelcontextprotocol/sdk/server/index.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import {
  CallToolRequestSchema,
  ListToolsRequestSchema,
  ListResourcesRequestSchema,
  ReadResourceRequestSchema,
} from '@modelcontextprotocol/sdk/types.js';
import * as fs from 'fs';
import * as path from 'path';

import { BrowserManager, PageController } from './browser/index.js';
import { RuntimeAnalyzer, ScriptAnalyzer } from './analyzers/index.js';
import {
  generateMarkdownReport,
  generateHTMLReport,
  exportReplicableCode,
} from './reporters/index.js';
import type { AnalysisResult, ExtractionResult, ReportFormat } from './types.js';
import {
  OpenPageInputSchema,
  ScrollAndRecordInputSchema,
  ExtractAnimationCodeInputSchema,
  InteractWithPageInputSchema,
  GetElementAnimationsInputSchema,
  CaptureCurrentStateInputSchema,
  GenerateReportInputSchema,
  SetOutputDirectoryInputSchema,
  DeepScriptAnalysisInputSchema,
  WatchElementInputSchema,
  TraceAnimationExecutionInputSchema,
  ExportReplicableCodeInputSchema,
} from './schemas.js';

// Global state
const browserManager = new BrowserManager();
let currentAnalysis: AnalysisResult | null = null;
let outputDir = './scroll-analysis-output';

// Ensure output directory exists
function ensureOutputDir(): void {
  if (!fs.existsSync(outputDir)) {
    fs.mkdirSync(outputDir, { recursive: true });
  }
}

// Create server
const server = new Server(
  {
    name: 'mcp-scroll-analyzer',
    version: '2.0.0',
  },
  {
    capabilities: {
      tools: {},
      resources: {},
    },
  }
);

// Tool definitions
server.setRequestHandler(ListToolsRequestSchema, async () => {
  return {
    tools: [
      {
        name: 'open_page',
        description:
          'Open a webpage in headless browser for analysis. This initializes the browser and navigates to the URL.',
        inputSchema: {
          type: 'object',
          properties: {
            url: { type: 'string', description: 'The URL to open and analyze' },
            viewport: {
              type: 'object',
              properties: {
                width: { type: 'number', default: 1920 },
                height: { type: 'number', default: 1080 },
              },
              description: 'Viewport dimensions',
            },
            waitForAnimations: {
              type: 'boolean',
              default: true,
              description: 'Wait for initial animations to complete',
            },
          },
          required: ['url'],
        },
      },
      {
        name: 'scroll_and_record',
        description:
          'Scroll through the entire page while recording video and capturing scroll-triggered animations.',
        inputSchema: {
          type: 'object',
          properties: {
            scrollSpeed: { type: 'number', default: 100, description: 'Pixels to scroll per step' },
            stepDelay: { type: 'number', default: 100, description: 'Milliseconds between steps' },
            captureScreenshots: { type: 'boolean', default: true },
            recordVideo: { type: 'boolean', default: true },
          },
        },
      },
      {
        name: 'extract_animation_code',
        description:
          'Extract GSAP, ScrollTrigger, and Lenis code using AST parsing. Much more reliable than regex.',
        inputSchema: {
          type: 'object',
          properties: {
            includeExternalScripts: { type: 'boolean', default: true },
          },
        },
      },
      {
        name: 'interact_with_page',
        description: 'Perform interactions on the page (click, hover, scroll to element, type).',
        inputSchema: {
          type: 'object',
          properties: {
            action: { type: 'string', enum: ['click', 'hover', 'scroll_to', 'type'] },
            selector: { type: 'string', description: 'CSS selector for the target element' },
            value: { type: 'string', description: 'Value to type (for type action)' },
            waitAfter: { type: 'number', default: 1000 },
          },
          required: ['action', 'selector'],
        },
      },
      {
        name: 'get_element_animations',
        description: 'Get detailed animation information for a specific element.',
        inputSchema: {
          type: 'object',
          properties: {
            selector: { type: 'string', description: 'CSS selector for the element' },
          },
          required: ['selector'],
        },
      },
      {
        name: 'capture_current_state',
        description: 'Capture a screenshot and animation state at the current scroll position.',
        inputSchema: {
          type: 'object',
          properties: {
            filename: { type: 'string', description: 'Custom filename for the screenshot' },
          },
        },
      },
      {
        name: 'get_scroll_triggers',
        description: 'Get all ScrollTrigger instances on the page with their configurations.',
        inputSchema: { type: 'object', properties: {} },
      },
      {
        name: 'analyze_lenis',
        description: 'Analyze Lenis smooth scroll configuration and behavior.',
        inputSchema: { type: 'object', properties: {} },
      },
      {
        name: 'generate_report',
        description: 'Generate a comprehensive report of the scroll animation analysis.',
        inputSchema: {
          type: 'object',
          properties: {
            format: { type: 'string', enum: ['json', 'markdown', 'html'], default: 'markdown' },
          },
        },
      },
      {
        name: 'close_browser',
        description: 'Close the browser and clean up resources.',
        inputSchema: { type: 'object', properties: {} },
      },
      {
        name: 'set_output_directory',
        description: 'Set the directory where analysis output will be saved.',
        inputSchema: {
          type: 'object',
          properties: {
            path: { type: 'string', description: 'Path to the output directory' },
          },
          required: ['path'],
        },
      },
      {
        name: 'deep_script_analysis',
        description: 'Perform deep analysis of all JavaScript for animation patterns.',
        inputSchema: {
          type: 'object',
          properties: {
            includeMinified: { type: 'boolean', default: false },
          },
        },
      },
      {
        name: 'watch_element',
        description: 'Watch a specific element for style/transform changes during scroll.',
        inputSchema: {
          type: 'object',
          properties: {
            selector: { type: 'string', description: 'CSS selector for the element' },
            duration: { type: 'number', default: 5000, description: 'How long to watch (ms)' },
            scrollThrough: { type: 'boolean', default: true },
          },
          required: ['selector'],
        },
      },
      {
        name: 'get_animation_css',
        description: 'Extract all CSS animations and keyframes from the page stylesheets.',
        inputSchema: { type: 'object', properties: {} },
      },
      {
        name: 'trace_animation_execution',
        description: 'Inject tracing to capture GSAP calls in real-time during scroll.',
        inputSchema: {
          type: 'object',
          properties: {
            scrollRange: {
              type: 'object',
              properties: {
                start: { type: 'number', default: 0 },
                end: { type: 'number', default: 100 },
              },
            },
          },
        },
      },
      {
        name: 'export_replicable_code',
        description: 'Generate standalone code to recreate the observed animations.',
        inputSchema: {
          type: 'object',
          properties: {
            targetElement: { type: 'string', description: "CSS selector or 'all'" },
            framework: { type: 'string', enum: ['vanilla', 'react', 'vue'], default: 'vanilla' },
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
      uri: 'analysis://current',
      name: 'Current Analysis',
      description: 'The current scroll animation analysis results',
      mimeType: 'application/json',
    });
  }

  ensureOutputDir();
  const files = fs.readdirSync(outputDir);
  for (const file of files) {
    if (file.endsWith('.json') || file.endsWith('.md') || file.endsWith('.html')) {
      resources.push({
        uri: `file://${path.join(outputDir, file)}`,
        name: file,
        description: `Saved analysis report: ${file}`,
        mimeType: file.endsWith('.json')
          ? 'application/json'
          : file.endsWith('.md')
            ? 'text/markdown'
            : 'text/html',
      });
    }
  }

  return { resources };
});

server.setRequestHandler(ReadResourceRequestSchema, async (request) => {
  const { uri } = request.params;

  if (uri === 'analysis://current' && currentAnalysis) {
    return {
      contents: [
        {
          uri,
          mimeType: 'application/json',
          text: JSON.stringify(currentAnalysis, null, 2),
        },
      ],
    };
  }

  if (uri.startsWith('file://')) {
    const filePath = uri.replace('file://', '');
    if (fs.existsSync(filePath)) {
      const content = fs.readFileSync(filePath, 'utf-8');
      return {
        contents: [
          {
            uri,
            mimeType: filePath.endsWith('.json')
              ? 'application/json'
              : filePath.endsWith('.md')
                ? 'text/markdown'
                : 'text/html',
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
      case 'set_output_directory': {
        const input = SetOutputDirectoryInputSchema.parse(args);
        outputDir = input.path;
        ensureOutputDir();
        return { content: [{ type: 'text', text: `Output directory set to: ${outputDir}` }] };
      }

      case 'open_page': {
        const input = OpenPageInputSchema.parse(args);
        ensureOutputDir();

        const viewport = input.viewport || { width: 1920, height: 1080 };

        const page = await browserManager.initialize({
          viewport,
          outputDir,
          headless: true,
        });

        await browserManager.navigate(input.url);

        if (input.waitForAnimations !== false) {
          await browserManager.waitForAnimations(2000);
        }

        const dimensions = await browserManager.getPageDimensions();

        // Initialize analysis result
        currentAnalysis = {
          url: input.url,
          analyzedAt: new Date().toISOString(),
          totalHeight: dimensions.totalHeight,
          viewportHeight: dimensions.viewportHeight,
          frames: [],
          extraction: {
            gsapCalls: [],
            timelines: [],
            scrollTriggers: [],
            lenisConfig: null,
            cssKeyframes: [],
            cssAnimations: [],
            cssTransitions: [],
            errors: [],
          },
          interactions: [],
          screenshots: [],
        };

        return {
          content: [
            {
              type: 'text',
              text: `Page opened: ${input.url}\nTotal height: ${dimensions.totalHeight}px\nViewport: ${viewport.width}x${viewport.height}\nReady for analysis.`,
            },
          ],
        };
      }

      case 'scroll_and_record': {
        if (!browserManager.hasPage() || !currentAnalysis) {
          throw new Error('No page open. Use open_page first.');
        }

        const input = ScrollAndRecordInputSchema.parse(args);
        const controller = new PageController(browserManager.getPage());

        const frames = await controller.scrollAndCapture({
          scrollSpeed: input.scrollSpeed,
          stepDelay: input.stepDelay,
          captureScreenshots: input.captureScreenshots,
          screenshotDir: outputDir,
        });

        currentAnalysis.frames = frames;
        currentAnalysis.screenshots = frames
          .filter((f) => f.screenshotPath)
          .map((f) => f.screenshotPath!);

        return {
          content: [
            {
              type: 'text',
              text: `Scroll recording complete.\nFrames captured: ${frames.length}\nAnimations detected: ${frames.reduce((acc, f) => acc + f.activeAnimations.length, 0)}\nScreenshots saved: ${currentAnalysis.screenshots.length}`,
            },
          ],
        };
      }

      case 'extract_animation_code': {
        if (!browserManager.hasPage() || !currentAnalysis) {
          throw new Error('No page open. Use open_page first.');
        }

        const input = ExtractAnimationCodeInputSchema.parse(args);
        const analyzer = new ScriptAnalyzer(browserManager.getPage());

        const extraction = await analyzer.analyze({
          includeExternalScripts: input.includeExternalScripts,
          parseMinified: false,
        });

        currentAnalysis.extraction = extraction;

        return {
          content: [
            {
              type: 'text',
              text: `Animation code extracted (AST-based):\n\nGSAP calls found: ${extraction.gsapCalls.length}\nTimelines found: ${extraction.timelines.length}\nScrollTriggers found: ${extraction.scrollTriggers.length}\nLenis detected: ${extraction.lenisConfig ? 'Yes' : 'No'}\nCSS keyframes: ${extraction.cssKeyframes.length}\nParse errors: ${extraction.errors.length}\n\n--- Sample GSAP Code ---\n${extraction.gsapCalls.slice(0, 3).map((c) => c.source.slice(0, 200)).join('\n\n')}`,
            },
          ],
        };
      }

      case 'interact_with_page': {
        if (!browserManager.hasPage() || !currentAnalysis) {
          throw new Error('No page open. Use open_page first.');
        }

        const input = InteractWithPageInputSchema.parse(args);
        const controller = new PageController(browserManager.getPage());

        const interaction = await controller.interact(
          input.action,
          input.selector,
          input.value,
          input.waitAfter
        );

        currentAnalysis.interactions.push(interaction);

        return {
          content: [
            {
              type: 'text',
              text: `Interaction completed: ${input.action} on ${input.selector}`,
            },
          ],
        };
      }

      case 'get_element_animations': {
        if (!browserManager.hasPage()) {
          throw new Error('No page open. Use open_page first.');
        }

        const input = GetElementAnimationsInputSchema.parse(args);
        const analyzer = new RuntimeAnalyzer(browserManager.getPage());
        const data = await analyzer.getElementAnimations(input.selector);

        if (!data) {
          throw new Error(`Element not found: ${input.selector}`);
        }

        return {
          content: [{ type: 'text', text: JSON.stringify(data, null, 2) }],
        };
      }

      case 'capture_current_state': {
        if (!browserManager.hasPage()) {
          throw new Error('No page open. Use open_page first.');
        }

        const input = CaptureCurrentStateInputSchema.parse(args);
        const controller = new PageController(browserManager.getPage());

        const screenshotName = input.filename || `capture-${Date.now()}.png`;
        const screenshotPath = path.join(outputDir, screenshotName);

        await browserManager.screenshot(screenshotPath);
        const state = await controller.getScrollState();

        return {
          content: [
            {
              type: 'text',
              text: `Screenshot saved: ${screenshotPath}\nScroll position: ${state.scrollY}px (${state.scrollPercent.toFixed(1)}%)`,
            },
          ],
        };
      }

      case 'get_scroll_triggers': {
        if (!browserManager.hasPage()) {
          throw new Error('No page open. Use open_page first.');
        }

        const analyzer = new RuntimeAnalyzer(browserManager.getPage());
        const triggers = await analyzer.getScrollTriggers();

        if (currentAnalysis) {
          currentAnalysis.extraction.scrollTriggers = triggers;
        }

        return {
          content: [
            {
              type: 'text',
              text: `ScrollTriggers found: ${triggers.length}\n\n${JSON.stringify(triggers, null, 2)}`,
            },
          ],
        };
      }

      case 'analyze_lenis': {
        if (!browserManager.hasPage()) {
          throw new Error('No page open. Use open_page first.');
        }

        const analyzer = new RuntimeAnalyzer(browserManager.getPage());
        const lenisData = await analyzer.getLenisConfig();

        return {
          content: [
            {
              type: 'text',
              text: lenisData
                ? `Lenis instance found!\n\nOptions:\n${JSON.stringify(lenisData.config, null, 2)}\n\nCurrent State:\n${JSON.stringify(lenisData.state, null, 2)}`
                : 'No Lenis instance found on the page.',
            },
          ],
        };
      }

      case 'generate_report': {
        if (!currentAnalysis) {
          throw new Error('No analysis data. Run scroll_and_record first.');
        }

        const input = GenerateReportInputSchema.parse(args);
        const format = input.format as ReportFormat;

        let report: string;
        let filename: string;

        switch (format) {
          case 'json':
            report = JSON.stringify(currentAnalysis, null, 2);
            filename = `analysis-${Date.now()}.json`;
            break;
          case 'html':
            report = generateHTMLReport(currentAnalysis);
            filename = `analysis-${Date.now()}.html`;
            break;
          default:
            report = generateMarkdownReport(currentAnalysis);
            filename = `analysis-${Date.now()}.md`;
        }

        const reportPath = path.join(outputDir, filename);
        fs.writeFileSync(reportPath, report);

        return {
          content: [
            {
              type: 'text',
              text: `Report generated: ${reportPath}\n\n${format === 'json' ? 'JSON data saved.' : report.slice(0, 2000)}${report.length > 2000 ? '\n\n... (truncated)' : ''}`,
            },
          ],
        };
      }

      case 'close_browser': {
        await browserManager.cleanup();
        return {
          content: [{ type: 'text', text: 'Browser closed and resources cleaned up.' }],
        };
      }

      case 'deep_script_analysis': {
        if (!browserManager.hasPage()) {
          throw new Error('No page open. Use open_page first.');
        }

        const input = DeepScriptAnalysisInputSchema.parse(args);
        const analyzer = new ScriptAnalyzer(browserManager.getPage());

        const result = await analyzer.deepAnalyze();

        return {
          content: [
            {
              type: 'text',
              text: `Deep Script Analysis Complete:\n\nGSAP Timelines: ${result.gsapTimelines.length}\nScrollTrigger Configs: ${result.scrollTriggerConfigs.length}\nTween Calls: ${result.tweenCalls.length}\nRuntime Patterns: ${result.animationPatterns.join(', ') || 'None detected'}`,
            },
          ],
        };
      }

      case 'watch_element': {
        if (!browserManager.hasPage()) {
          throw new Error('No page open. Use open_page first.');
        }

        const input = WatchElementInputSchema.parse(args);
        const controller = new PageController(browserManager.getPage());

        const changes = await controller.watchElement(
          input.selector,
          input.duration,
          input.scrollThrough
        );

        return {
          content: [
            {
              type: 'text',
              text: `Element Watch Complete: ${input.selector}\n\nSignificant style changes: ${changes.length}\n\n${changes.slice(0, 30).map((c) => `At ${c.scrollY}px: ${c.property} changed from "${c.from}" to "${c.to}"`).join('\n')}${changes.length > 30 ? `\n... and ${changes.length - 30} more` : ''}`,
            },
          ],
        };
      }

      case 'get_animation_css': {
        if (!browserManager.hasPage()) {
          throw new Error('No page open. Use open_page first.');
        }

        const { extractCSSAnimations } = await import('./extractors/css-extractor.js');
        const cssResult = await extractCSSAnimations(browserManager.getPage());

        return {
          content: [
            {
              type: 'text',
              text: `CSS Animation Analysis:\n\nKeyframes Found: ${cssResult.keyframes.length}\n${cssResult.keyframes.map((k) => `@keyframes ${k.name} {\n${k.rules}}`).join('\n\n')}\n\nElements with CSS Animations: ${cssResult.animatedElements.length}\n${cssResult.animatedElements.map((e) => `  ${e.selector}: ${e.animation}`).join('\n')}\n\nElements with Transitions: ${cssResult.transitions.length}\n${cssResult.transitions.slice(0, 20).map((e) => `  ${e.selector}: ${e.transition}`).join('\n')}`,
            },
          ],
        };
      }

      case 'trace_animation_execution': {
        if (!browserManager.hasPage()) {
          throw new Error('No page open. Use open_page first.');
        }

        const input = TraceAnimationExecutionInputSchema.parse(args);
        const scrollRange = input.scrollRange || { start: 0, end: 100 };

        const analyzer = new RuntimeAnalyzer(browserManager.getPage());
        const controller = new PageController(browserManager.getPage());

        await analyzer.injectTracer();

        // Scroll through the range
        const steps = 50;
        for (let i = 0; i <= steps; i++) {
          const percent = scrollRange.start + ((scrollRange.end - scrollRange.start) * i) / steps;
          await controller.scrollToPercent(percent);
          await browserManager.getPage().waitForTimeout(50);
        }

        const traces = await analyzer.getTraces();
        await controller.scrollToPercent(0);

        return {
          content: [
            {
              type: 'text',
              text: `Animation Execution Trace (${scrollRange.start}% - ${scrollRange.end}%):\n\nGSAP Calls Captured: ${traces.length}\n\n${traces.slice(0, 30).map((t) => `  gsap.${t.method}("${t.target}", ${t.vars.slice(0, 80)}) @ ${t.scrollY}px`).join('\n')}${traces.length > 30 ? `\n  ... and ${traces.length - 30} more calls` : ''}`,
            },
          ],
        };
      }

      case 'export_replicable_code': {
        if (!currentAnalysis) {
          throw new Error('No analysis data. Run scroll_and_record and extract_animation_code first.');
        }

        const input = ExportReplicableCodeInputSchema.parse(args);
        const framework = input.framework as 'vanilla' | 'react' | 'vue';

        const code = exportReplicableCode(currentAnalysis, framework);

        const ext = framework === 'vanilla' ? 'html' : framework === 'react' ? 'jsx' : 'vue';
        const filename = `replicated-animation.${ext}`;
        const filePath = path.join(outputDir, filename);
        fs.writeFileSync(filePath, code);

        return {
          content: [
            {
              type: 'text',
              text: `Replicable code generated and saved to: ${filePath}\n\nFramework: ${framework}\nGSAP snippets included: ${Math.min(currentAnalysis.extraction.gsapCalls.length, 10)}\nLenis integration: ${currentAnalysis.extraction.lenisConfig ? 'Yes' : 'No'}\n\n\`\`\`${ext}\n${code.slice(0, 1500)}${code.length > 1500 ? '\n... (truncated)' : ''}\n\`\`\``,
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
          type: 'text',
          text: `Error: ${error instanceof Error ? error.message : String(error)}`,
        },
      ],
      isError: true,
    };
  }
});

// Start the server
async function main(): Promise<void> {
  const transport = new StdioServerTransport();
  await server.connect(transport);
  // Note: Using stderr to avoid corrupting JSON-RPC protocol on stdout
  console.error('MCP Scroll Analyzer server running (v2.0.0)...');
}

main().catch(console.error);
