/**
 * Browser lifecycle management using Playwright
 */

import { chromium, Browser, BrowserContext, Page } from 'playwright';
import type { BrowserConfig } from '../types.js';

export class BrowserManager {
  private browser: Browser | null = null;
  private context: BrowserContext | null = null;
  private page: Page | null = null;
  private config: BrowserConfig | null = null;

  async initialize(config: BrowserConfig): Promise<Page> {
    // Cleanup any existing instance
    await this.cleanup();

    this.config = config;

    // Launch browser
    this.browser = await chromium.launch({
      headless: config.headless,
    });

    // Create context with video recording
    this.context = await this.browser.newContext({
      viewport: config.viewport,
      recordVideo: {
        dir: config.outputDir,
        size: config.viewport,
      },
    });

    // Create page
    this.page = await this.context.newPage();

    // Inject detection script before navigation
    await this.injectDetectionScript();

    return this.page;
  }

  /**
   * Inject script to hook into GSAP/ScrollTrigger/Lenis at load time
   */
  private async injectDetectionScript(): Promise<void> {
    if (!this.page) return;

    await this.page.addInitScript(() => {
      // Storage for detected animation data
      (window as unknown as Record<string, unknown>).__scrollAnalyzer = {
        gsapAnimations: [],
        scrollTriggers: [],
        lenisInstance: null,
        interactions: [],
        gsapTraces: [],
      };

      // Try to capture GSAP when it's defined
      const checkForGsap = () => {
        const win = window as unknown as Record<string, unknown>;
        if (win.gsap) {
          win.__gsapRef = win.gsap;
        }
        if (win.ScrollTrigger) {
          win.__scrollTriggerRef = win.ScrollTrigger;
        }
        if (win.Lenis) {
          win.__lenisRef = win.Lenis;
        }
      };

      // Check immediately and after a delay
      checkForGsap();
      setTimeout(checkForGsap, 1000);
      setTimeout(checkForGsap, 3000);

      // Also try to intercept property definitions
      const originalDefineProperty = Object.defineProperty;
      Object.defineProperty = function <T>(
        obj: T,
        prop: PropertyKey,
        descriptor: PropertyDescriptor
      ): T {
        const result = originalDefineProperty.call(Object, obj, prop, descriptor) as T;

        // Check if GSAP-related property was defined
        if (
          obj === window &&
          (prop === 'gsap' || prop === 'ScrollTrigger' || prop === 'Lenis')
        ) {
          checkForGsap();
        }

        return result;
      };
    });
  }

  /**
   * Navigate to a URL
   */
  async navigate(
    url: string,
    options: { waitUntil?: 'load' | 'domcontentloaded' | 'networkidle' } = {}
  ): Promise<void> {
    if (!this.page) {
      throw new Error('No page initialized. Call initialize() first.');
    }

    await this.page.goto(url, {
      waitUntil: options.waitUntil || 'networkidle',
      timeout: this.config?.timeout || 30000,
    });
  }

  /**
   * Get the current page instance
   */
  getPage(): Page {
    if (!this.page) {
      throw new Error('No page open. Use open_page first.');
    }
    return this.page;
  }

  /**
   * Check if a page is currently open
   */
  hasPage(): boolean {
    return this.page !== null;
  }

  /**
   * Get page dimensions
   */
  async getPageDimensions(): Promise<{ totalHeight: number; viewportHeight: number }> {
    if (!this.page) {
      throw new Error('No page open.');
    }

    return this.page.evaluate(() => ({
      totalHeight: document.documentElement.scrollHeight,
      viewportHeight: window.innerHeight,
    }));
  }

  /**
   * Wait for animations to settle
   */
  async waitForAnimations(ms: number = 2000): Promise<void> {
    if (!this.page) return;
    await this.page.waitForTimeout(ms);
  }

  /**
   * Take a screenshot
   */
  async screenshot(path: string, fullPage: boolean = false): Promise<void> {
    if (!this.page) {
      throw new Error('No page open.');
    }
    await this.page.screenshot({ path, fullPage });
  }

  /**
   * Clean up all resources
   */
  async cleanup(): Promise<void> {
    if (this.context) {
      await this.context.close();
    }
    if (this.browser) {
      await this.browser.close();
    }
    this.browser = null;
    this.context = null;
    this.page = null;
    this.config = null;
  }

  /**
   * Get the video recording path (if recording was enabled)
   */
  async getVideoPath(): Promise<string | null> {
    if (!this.page) return null;

    const video = this.page.video();
    if (!video) return null;

    try {
      return await video.path();
    } catch {
      return null;
    }
  }
}
