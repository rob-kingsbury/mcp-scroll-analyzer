/**
 * Script analyzer - orchestrates all extractors
 */

import type { Page } from 'playwright';
import { GSAPExtractor } from '../extractors/gsap-extractor.js';
import { LenisExtractor } from '../extractors/lenis-extractor.js';
import { extractCSSAnimations } from '../extractors/css-extractor.js';
import type { ExtractionResult, ExtractionError } from '../types.js';

export interface ScriptAnalyzerOptions {
  includeExternalScripts: boolean;
  parseMinified: boolean;
}

export class ScriptAnalyzer {
  private gsapExtractor = new GSAPExtractor();
  private lenisExtractor = new LenisExtractor();

  constructor(private page: Page) {}

  /**
   * Analyze all scripts on the page
   */
  async analyze(
    options: ScriptAnalyzerOptions = {
      includeExternalScripts: true,
      parseMinified: false,
    }
  ): Promise<ExtractionResult> {
    const result: ExtractionResult = {
      gsapCalls: [],
      timelines: [],
      scrollTriggers: [],
      lenisConfig: null,
      cssKeyframes: [],
      cssAnimations: [],
      cssTransitions: [],
      errors: [],
    };

    // Extract inline scripts
    const inlineScripts = await this.getInlineScripts();
    for (const script of inlineScripts) {
      this.analyzeScript(script, result, options);
    }

    // Extract external scripts if requested
    if (options.includeExternalScripts) {
      const externalScripts = await this.fetchExternalScripts();
      for (const script of externalScripts) {
        this.analyzeScript(script.content, result, options);
      }
    }

    // Extract CSS animations
    try {
      const cssResult = await extractCSSAnimations(this.page);
      result.cssKeyframes = cssResult.keyframes;
      result.cssAnimations = cssResult.animatedElements;
      result.cssTransitions = cssResult.transitions;
    } catch (error) {
      result.errors.push({
        type: 'unknown',
        message: `CSS extraction failed: ${error instanceof Error ? error.message : String(error)}`,
      });
    }

    return result;
  }

  /**
   * Analyze a single script
   */
  private analyzeScript(
    code: string,
    result: ExtractionResult,
    options: ScriptAnalyzerOptions
  ): void {
    // Skip minified code if not requested
    if (!options.parseMinified && this.isMinified(code)) {
      return;
    }

    // Extract GSAP
    const gsapResult = this.gsapExtractor.extract(code, {
      includeSource: true,
      parseMinified: options.parseMinified,
    });
    result.gsapCalls.push(...gsapResult.calls);
    result.timelines.push(...gsapResult.timelines);
    result.scrollTriggers.push(...gsapResult.scrollTriggers);

    // Convert GSAP errors to ExtractionError format
    for (const error of gsapResult.errors) {
      result.errors.push({
        type: 'parse',
        message: error.message,
        source: error.source,
      });
    }

    // Extract Lenis
    const lenisResult = this.lenisExtractor.extract(code);
    if (lenisResult.configs.length > 0 && !result.lenisConfig) {
      result.lenisConfig = lenisResult.configs[0];
    }

    for (const error of lenisResult.errors) {
      result.errors.push({
        type: 'parse',
        message: error.message,
        source: error.source,
      });
    }
  }

  /**
   * Check if code appears to be minified
   */
  private isMinified(code: string): boolean {
    // Heuristic: minified code has very long lines
    const lines = code.split('\n');
    const avgLineLength =
      lines.reduce((sum, line) => sum + line.length, 0) / lines.length;
    return avgLineLength > 500 && lines.length < 10;
  }

  /**
   * Get all inline script contents
   */
  private async getInlineScripts(): Promise<string[]> {
    return this.page.evaluate(() => {
      const scripts: string[] = [];
      document.querySelectorAll('script:not([src])').forEach((script) => {
        if (script.textContent) {
          scripts.push(script.textContent);
        }
      });
      return scripts;
    });
  }

  /**
   * Fetch and return external script contents
   */
  private async fetchExternalScripts(): Promise<
    Array<{ url: string; content: string }>
  > {
    // Get script URLs
    const scriptUrls = await this.page.evaluate(() => {
      const urls: string[] = [];
      document.querySelectorAll('script[src]').forEach((script) => {
        const src = (script as HTMLScriptElement).src;
        // Skip CDN libraries - we only want site-specific code
        if (
          src &&
          !src.includes('cdnjs') &&
          !src.includes('unpkg') &&
          !src.includes('jsdelivr') &&
          !src.includes('cloudflare') &&
          !src.includes('googleapis')
        ) {
          urls.push(src);
        }
      });
      return urls;
    });

    const scripts: Array<{ url: string; content: string }> = [];

    for (const url of scriptUrls) {
      try {
        const content = await this.page.evaluate(async (scriptUrl) => {
          try {
            const res = await fetch(scriptUrl);
            if (!res.ok) return null;
            return await res.text();
          } catch {
            return null;
          }
        }, url);

        if (content) {
          scripts.push({ url, content });
        }
      } catch {
        // CORS or network error - skip
      }
    }

    return scripts;
  }

  /**
   * Deep script analysis with more patterns
   */
  async deepAnalyze(): Promise<{
    gsapTimelines: Array<{ config: string; context: string }>;
    scrollTriggerConfigs: Array<{ config: string; context: string }>;
    tweenCalls: string[];
    animationPatterns: string[];
  }> {
    const result = {
      gsapTimelines: [] as Array<{ config: string; context: string }>,
      scrollTriggerConfigs: [] as Array<{ config: string; context: string }>,
      tweenCalls: [] as string[],
      animationPatterns: [] as string[],
    };

    // Check runtime GSAP state
    const runtimeInfo = await this.page.evaluate(() => {
      const patterns: string[] = [];
      const win = window as unknown as Record<string, unknown>;

      const gsap = win.gsap as Record<string, unknown> | undefined;
      if (gsap && typeof gsap === 'object') {
        if (gsap.globalTimeline && typeof gsap.globalTimeline === 'object') {
          const timeline = gsap.globalTimeline as {
            getChildren?: () => unknown[];
          };
          if (timeline.getChildren) {
            patterns.push(
              `Active GSAP timeline with ${timeline.getChildren().length} children`
            );
          }
        }
      }

      const ST = win.ScrollTrigger as Record<string, unknown> | undefined;
      if (ST && typeof ST === 'object') {
        const stObj = ST as { getAll?: () => unknown[] };
        if (stObj.getAll) {
          patterns.push(
            `${stObj.getAll().length} active ScrollTrigger instances`
          );
        }
      }

      return patterns;
    });

    result.animationPatterns = runtimeInfo;

    return result;
  }
}
