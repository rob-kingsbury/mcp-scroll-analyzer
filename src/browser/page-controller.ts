/**
 * Page interaction controller - scroll, interact, capture
 */

import type { Page } from 'playwright';
import type { ScrollFrame, AnimationInfo, InteractionEvent, StyleChange } from '../types.js';

export interface ScrollOptions {
  scrollSpeed: number;
  stepDelay: number;
  captureScreenshots: boolean;
  screenshotDir: string;
}

export class PageController {
  constructor(private page: Page) {}

  /**
   * Scroll through the entire page and capture frames
   */
  async scrollAndCapture(options: ScrollOptions): Promise<ScrollFrame[]> {
    const frames: ScrollFrame[] = [];

    // Get total scroll height
    const totalHeight = await this.page.evaluate(
      () => document.documentElement.scrollHeight - window.innerHeight
    );

    let currentScroll = 0;
    let frameIndex = 0;

    while (currentScroll < totalHeight) {
      // Scroll to position
      await this.page.evaluate((y) => window.scrollTo(0, y), currentScroll);
      await this.page.waitForTimeout(options.stepDelay);

      // Capture animation state
      const frameData = await this.captureFrameState();

      // Capture screenshot at key positions (every 10 frames)
      if (options.captureScreenshots && frameIndex % 10 === 0) {
        const screenshotPath = `${options.screenshotDir}/frame-${frameIndex.toString().padStart(4, '0')}.png`;
        await this.page.screenshot({ path: screenshotPath });
        frameData.screenshotPath = screenshotPath;
      }

      frames.push(frameData);
      currentScroll += options.scrollSpeed;
      frameIndex++;
    }

    // Scroll back to top
    await this.page.evaluate(() => window.scrollTo(0, 0));

    return frames;
  }

  /**
   * Capture the current animation state at the current scroll position
   */
  async captureFrameState(): Promise<ScrollFrame> {
    return this.page.evaluate(() => {
      const getActiveAnimations = (): AnimationInfo[] => {
        const animations: AnimationInfo[] = [];

        // Check for GSAP
        const win = window as unknown as Record<string, unknown>;
        const gsap = win.gsap as Record<string, unknown> | undefined;

        if (gsap && typeof gsap.globalTimeline === 'object') {
          const timeline = gsap.globalTimeline as {
            getChildren?: () => Array<Record<string, unknown>>;
          };
          if (timeline.getChildren) {
            const children = timeline.getChildren();
            children.forEach((tween) => {
              if (tween && typeof tween.isActive === 'function' && tween.isActive()) {
                const targets =
                  typeof tween.targets === 'function' ? tween.targets() : [];
                targets.forEach((target: unknown) => {
                  if (target instanceof Element) {
                    animations.push({
                      selector: getSelector(target),
                      properties: getAnimatedProperties(target),
                      gsapData: {
                        duration:
                          typeof tween.duration === 'function' ? tween.duration() : 0,
                        ease:
                          ((tween.vars as Record<string, unknown>)?.ease as string) ||
                          'power1.out',
                      },
                    });
                  }
                });
              }
            });
          }
        }

        // Check CSS animations
        document.querySelectorAll('*').forEach((el) => {
          const style = getComputedStyle(el);
          if (style.animationName !== 'none' || style.transform !== 'none') {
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
        if (el.className && typeof el.className === 'string') {
          const classes = el.className.trim().split(/\s+/).slice(0, 2).join('.');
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
        scrollPercent:
          (window.scrollY /
            (document.documentElement.scrollHeight - window.innerHeight)) *
          100,
        timestamp: Date.now(),
        activeAnimations: getActiveAnimations(),
        visibleElements: [],
      };
    });
  }

  /**
   * Perform an interaction on the page
   */
  async interact(
    action: 'click' | 'hover' | 'scroll_to' | 'type',
    selector: string,
    value?: string,
    waitAfter: number = 1000
  ): Promise<InteractionEvent> {
    const element = await this.page.$(selector);
    if (!element) {
      throw new Error(`Element not found: ${selector}`);
    }

    const interaction: InteractionEvent = {
      type: action === 'scroll_to' ? 'scroll' : action,
      timestamp: Date.now(),
      target: selector,
    };

    switch (action) {
      case 'click':
        await element.click();
        break;
      case 'hover':
        await element.hover();
        break;
      case 'scroll_to':
        await element.scrollIntoViewIfNeeded();
        break;
      case 'type':
        if (!value) throw new Error('Value required for type action');
        await element.type(value);
        interaction.value = value;
        break;
    }

    await this.page.waitForTimeout(waitAfter);

    // Capture position
    const box = await element.boundingBox();
    if (box) {
      interaction.x = box.x + box.width / 2;
      interaction.y = box.y + box.height / 2;
    }

    return interaction;
  }

  /**
   * Watch an element for style changes during scroll
   */
  async watchElement(
    selector: string,
    duration: number = 5000,
    scrollThrough: boolean = true
  ): Promise<StyleChange[]> {
    // Set up mutation observer and style tracking
    await this.page.evaluate((sel: string) => {
      const el = document.querySelector(sel);
      if (!el) return;

      const win = window as unknown as Record<string, unknown>;
      win.__watchedChanges = [];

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
      (win.__watchedChanges as unknown[]).push(captureStyles());

      // Set up scroll listener
      const scrollHandler = () => {
        (win.__watchedChanges as unknown[]).push(captureStyles());
      };
      window.addEventListener('scroll', scrollHandler);
      win.__scrollHandler = scrollHandler;
    }, selector);

    if (scrollThrough) {
      const totalHeight = await this.page.evaluate(
        () => document.documentElement.scrollHeight - window.innerHeight
      );
      const steps = 20;
      const stepSize = totalHeight / steps;

      for (let i = 0; i <= steps; i++) {
        await this.page.evaluate((y) => window.scrollTo(0, y), i * stepSize);
        await this.page.waitForTimeout(duration / steps);
      }

      // Scroll back
      await this.page.evaluate(() => window.scrollTo(0, 0));
    } else {
      await this.page.waitForTimeout(duration);
    }

    // Collect results and cleanup
    const watchedChanges = await this.page.evaluate(() => {
      const win = window as unknown as Record<string, unknown>;
      window.removeEventListener('scroll', win.__scrollHandler as EventListener);
      return win.__watchedChanges as Array<{
        scrollY: number;
        styles: Record<string, string>;
      }>;
    });

    // Find significant changes
    const significantChanges: StyleChange[] = [];
    for (let i = 1; i < watchedChanges.length; i++) {
      const prev = watchedChanges[i - 1];
      const curr = watchedChanges[i];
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

    return significantChanges;
  }

  /**
   * Get current scroll state
   */
  async getScrollState(): Promise<{ scrollY: number; scrollPercent: number }> {
    return this.page.evaluate(() => ({
      scrollY: window.scrollY,
      scrollPercent:
        (window.scrollY /
          (document.documentElement.scrollHeight - window.innerHeight)) *
        100,
    }));
  }

  /**
   * Scroll to a specific percentage of the page
   */
  async scrollToPercent(percent: number): Promise<void> {
    await this.page.evaluate((pct) => {
      const totalHeight =
        document.documentElement.scrollHeight - window.innerHeight;
      window.scrollTo(0, (pct / 100) * totalHeight);
    }, percent);
  }
}
