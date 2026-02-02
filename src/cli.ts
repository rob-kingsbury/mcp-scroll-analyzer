#!/usr/bin/env node

/**
 * CLI for MCP Scroll Analyzer
 *
 * Provides standalone command-line access to the scroll animation analysis
 * capabilities without requiring MCP integration.
 */

import { program } from 'commander';
import * as fs from 'fs';
import * as path from 'path';
import { BrowserManager, PageController } from './browser/index.js';
import { ScriptAnalyzer } from './analyzers/script-analyzer.js';
import { RuntimeAnalyzer } from './analyzers/runtime-analyzer.js';
import {
  generateMarkdownReport,
  generateHTMLReport,
  exportReplicableCode,
} from './reporters/index.js';
import type { AnalysisResult, ReportFormat } from './types.js';

program
  .name('scroll-analyzer')
  .description('Analyze scroll animations on any webpage')
  .version('2.0.0');

program
  .command('analyze <url>')
  .description('Analyze a webpage and generate a report')
  .option('-o, --output <dir>', 'Output directory', './scroll-analysis-output')
  .option('-f, --format <type>', 'Report format (json|markdown|html)', 'markdown')
  .option('--no-headless', 'Run browser in visible mode')
  .option('-w, --width <pixels>', 'Viewport width', '1920')
  .option('-h, --height <pixels>', 'Viewport height', '1080')
  .option('--scroll-speed <pixels>', 'Pixels per scroll step', '100')
  .option('--no-screenshots', 'Skip screenshot capture')
  .action(async (url, options) => {
    const browserManager = new BrowserManager();

    try {
      console.log(`\n🔍 Analyzing: ${url}\n`);

      // Ensure output directory exists
      if (!fs.existsSync(options.output)) {
        fs.mkdirSync(options.output, { recursive: true });
      }

      // Initialize browser
      console.log('→ Launching browser...');
      const viewport = {
        width: parseInt(options.width, 10),
        height: parseInt(options.height, 10),
      };

      await browserManager.initialize({
        viewport,
        outputDir: options.output,
        headless: options.headless !== false,
      });

      // Navigate
      console.log('→ Loading page...');
      await browserManager.navigate(url);
      await browserManager.waitForAnimations(2000);

      const dimensions = await browserManager.getPageDimensions();
      console.log(`  Page height: ${dimensions.totalHeight}px`);

      // Initialize analysis
      const analysis: AnalysisResult = {
        url,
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

      // Scroll and capture
      console.log('→ Scrolling and capturing animations...');
      const controller = new PageController(browserManager.getPage());
      const frames = await controller.scrollAndCapture({
        scrollSpeed: parseInt(options.scrollSpeed, 10),
        stepDelay: 100,
        captureScreenshots: options.screenshots !== false,
        screenshotDir: options.output,
      });
      analysis.frames = frames;
      analysis.screenshots = frames
        .filter((f) => f.screenshotPath)
        .map((f) => f.screenshotPath!);
      console.log(`  Captured ${frames.length} frames`);

      // Extract code
      console.log('→ Extracting animation code (AST parsing)...');
      const scriptAnalyzer = new ScriptAnalyzer(browserManager.getPage());
      const extraction = await scriptAnalyzer.analyze({
        includeExternalScripts: true,
        parseMinified: false,
      });
      analysis.extraction = extraction;
      console.log(`  Found ${extraction.gsapCalls.length} GSAP calls`);
      console.log(`  Found ${extraction.scrollTriggers.length} ScrollTriggers`);
      console.log(`  Lenis: ${extraction.lenisConfig ? 'Yes' : 'No'}`);

      // Get runtime ScrollTriggers
      const runtimeAnalyzer = new RuntimeAnalyzer(browserManager.getPage());
      const runtimeTriggers = await runtimeAnalyzer.getScrollTriggers();
      if (runtimeTriggers.length > 0) {
        console.log(`  Runtime ScrollTriggers: ${runtimeTriggers.length}`);
      }

      // Generate report
      console.log(`→ Generating ${options.format} report...`);
      const format = options.format as ReportFormat;
      let report: string;
      let filename: string;

      switch (format) {
        case 'json':
          report = JSON.stringify(analysis, null, 2);
          filename = 'analysis.json';
          break;
        case 'html':
          report = generateHTMLReport(analysis);
          filename = 'analysis.html';
          break;
        default:
          report = generateMarkdownReport(analysis);
          filename = 'analysis.md';
      }

      const reportPath = path.join(options.output, filename);
      fs.writeFileSync(reportPath, report);
      console.log(`  Saved to: ${reportPath}`);

      // Summary
      console.log('\n✅ Analysis complete!\n');
      console.log('Summary:');
      console.log(`  • GSAP calls: ${extraction.gsapCalls.length}`);
      console.log(`  • ScrollTriggers: ${extraction.scrollTriggers.length}`);
      console.log(`  • Timelines: ${extraction.timelines.length}`);
      console.log(`  • CSS keyframes: ${extraction.cssKeyframes.length}`);
      console.log(`  • Screenshots: ${analysis.screenshots.length}`);
      console.log(`  • Errors: ${extraction.errors.length}`);
      console.log(`\nOutput: ${options.output}`);
    } catch (error) {
      console.error(
        '\n❌ Error:',
        error instanceof Error ? error.message : String(error)
      );
      process.exit(1);
    } finally {
      await browserManager.cleanup();
    }
  });

program
  .command('export <url>')
  .description('Analyze and export replicable code')
  .option('-o, --output <dir>', 'Output directory', './scroll-analysis-output')
  .option('-t, --target <framework>', 'Target framework (vanilla|react|vue)', 'vanilla')
  .action(async (url, options) => {
    const browserManager = new BrowserManager();

    try {
      console.log(`\n🔍 Analyzing: ${url}\n`);

      if (!fs.existsSync(options.output)) {
        fs.mkdirSync(options.output, { recursive: true });
      }

      await browserManager.initialize({
        viewport: { width: 1920, height: 1080 },
        outputDir: options.output,
        headless: true,
      });

      await browserManager.navigate(url);
      await browserManager.waitForAnimations(2000);

      const dimensions = await browserManager.getPageDimensions();

      const analysis: AnalysisResult = {
        url,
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

      console.log('→ Extracting animation code...');
      const scriptAnalyzer = new ScriptAnalyzer(browserManager.getPage());
      analysis.extraction = await scriptAnalyzer.analyze({
        includeExternalScripts: true,
        parseMinified: false,
      });

      console.log(`→ Generating ${options.target} code...`);
      const framework = options.target as 'vanilla' | 'react' | 'vue';
      const code = exportReplicableCode(analysis, framework);

      const ext = framework === 'vanilla' ? 'html' : framework === 'react' ? 'jsx' : 'vue';
      const filename = `replicated-animation.${ext}`;
      const filePath = path.join(options.output, filename);
      fs.writeFileSync(filePath, code);

      console.log(`\n✅ Code exported to: ${filePath}`);
      console.log(`  • GSAP snippets included: ${Math.min(analysis.extraction.gsapCalls.length, 10)}`);
      console.log(`  • Lenis integration: ${analysis.extraction.lenisConfig ? 'Yes' : 'No'}`);
    } catch (error) {
      console.error(
        '\n❌ Error:',
        error instanceof Error ? error.message : String(error)
      );
      process.exit(1);
    } finally {
      await browserManager.cleanup();
    }
  });

program.parse();
