/**
 * Runtime analyzer - queries GSAP/ScrollTrigger/Lenis state via page.evaluate()
 *
 * This module PRESERVES the working runtime introspection patterns from the original code.
 * It uses official GSAP/ScrollTrigger APIs directly rather than regex.
 */

import type { Page } from 'playwright';
import type {
  AnimationInfo,
  ScrollTriggerConfig,
  LenisConfig,
  LenisState,
} from '../types.js';

export interface RuntimeScrollTrigger extends ScrollTriggerConfig {
  progress?: number;
  triggerElement?: string;
}

export interface ElementAnimationData {
  selector: string;
  computedStyle: Record<string, string>;
  gsapTweens: Array<{
    duration: number;
    progress: number;
    vars: Record<string, unknown>;
  }>;
  scrollTriggers: RuntimeScrollTrigger[];
}

export class RuntimeAnalyzer {
  constructor(private page: Page) {}

  /**
   * Get all active GSAP animations at the current scroll position
   */
  async getActiveAnimations(): Promise<AnimationInfo[]> {
    return this.page.evaluate(() => {
      const animations: AnimationInfo[] = [];
      const win = window as unknown as Record<string, unknown>;
      const gsap = win.gsap as Record<string, unknown> | undefined;

      if (gsap && typeof gsap.globalTimeline === 'object') {
        const timeline = gsap.globalTimeline as {
          getChildren?: () => Array<Record<string, unknown>>;
        };
        if (timeline.getChildren) {
          const children = timeline.getChildren();
          children.forEach((tween) => {
            if (
              tween &&
              typeof tween.isActive === 'function' &&
              tween.isActive()
            ) {
              const targets =
                typeof tween.targets === 'function' ? tween.targets() : [];
              targets.forEach((target: unknown) => {
                if (target instanceof Element) {
                  const getSelector = (el: Element): string => {
                    if (el.id) return `#${el.id}`;
                    if (el.className && typeof el.className === 'string') {
                      const classes = el.className
                        .trim()
                        .split(/\s+/)
                        .slice(0, 2)
                        .join('.');
                      if (classes)
                        return `${el.tagName.toLowerCase()}.${classes}`;
                    }
                    return el.tagName.toLowerCase();
                  };

                  const style = getComputedStyle(target);
                  animations.push({
                    selector: getSelector(target),
                    properties: {
                      transform: style.transform,
                      opacity: style.opacity,
                      visibility: style.visibility,
                    },
                    gsapData: {
                      duration:
                        typeof tween.duration === 'function'
                          ? tween.duration()
                          : 0,
                      ease:
                        ((tween.vars as Record<string, unknown>)
                          ?.ease as string) || 'power1.out',
                    },
                  });
                }
              });
            }
          });
        }
      }

      return animations;
    });
  }

  /**
   * Get all ScrollTrigger instances
   */
  async getScrollTriggers(): Promise<RuntimeScrollTrigger[]> {
    return this.page.evaluate(() => {
      const win = window as unknown as Record<string, unknown>;
      const ScrollTrigger = win.ScrollTrigger as Record<string, unknown> | undefined;

      if (!ScrollTrigger || typeof ScrollTrigger.getAll !== 'function') {
        return [];
      }

      const allTriggers = ScrollTrigger.getAll() as Array<
        Record<string, unknown>
      >;
      return allTriggers.map((st) => {
        const trigger = st.trigger as Element | undefined;
        return {
          triggerElement: trigger
            ? trigger.id || (trigger.className as string) || trigger.tagName
            : 'unknown',
          start: st.start as string | number | undefined,
          end: st.end as string | number | undefined,
          scrub: st.scrub as boolean | number | undefined,
          pin: !!st.pin,
          markers: st.markers as boolean | undefined,
          progress: st.progress as number | undefined,
        };
      });
    });
  }

  /**
   * Get Lenis smooth scroll configuration
   */
  async getLenisConfig(): Promise<{ config: LenisConfig; state: LenisState } | null> {
    return this.page.evaluate(() => {
      const win = window as unknown as Record<string, unknown>;
      const lenis =
        win.lenis ||
        win.Lenis ||
        win.__lenis ||
        (win.__scrollAnalyzer as Record<string, unknown>)?.lenisInstance;

      if (!lenis) {
        return null;
      }

      const lenisObj = lenis as Record<string, unknown>;
      return {
        config: {
          duration: lenisObj.duration as number | undefined,
          easing: lenisObj.easing?.toString(),
          orientation: lenisObj.orientation as 'vertical' | 'horizontal' | undefined,
          gestureOrientation: lenisObj.gestureOrientation as
            | 'vertical'
            | 'horizontal'
            | 'both'
            | undefined,
          smoothWheel: lenisObj.smoothWheel as boolean | undefined,
          wheelMultiplier: lenisObj.wheelMultiplier as number | undefined,
          touchMultiplier: lenisObj.touchMultiplier as number | undefined,
          infinite: lenisObj.infinite as boolean | undefined,
          source: 'runtime',
        },
        state: {
          scroll: lenisObj.scroll as number,
          velocity: lenisObj.velocity as number,
          isScrolling: lenisObj.isScrolling as boolean,
        },
      };
    });
  }

  /**
   * Get detailed animation data for a specific element
   */
  async getElementAnimations(selector: string): Promise<ElementAnimationData | null> {
    return this.page.evaluate((sel: string) => {
      const element = document.querySelector(sel);
      if (!element) return null;

      const result: ElementAnimationData = {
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
      const win = window as unknown as Record<string, unknown>;
      const gsap = win.gsap as Record<string, unknown> | undefined;

      if (gsap && typeof gsap.getTweensOf === 'function') {
        const tweens = gsap.getTweensOf(element) as Array<
          Record<string, unknown>
        >;
        result.gsapTweens = tweens.map((t) => ({
          duration: typeof t.duration === 'function' ? t.duration() : 0,
          progress: typeof t.progress === 'function' ? t.progress() : 0,
          vars: (t.vars as Record<string, unknown>) || {},
        }));
      }

      // Check ScrollTrigger
      const ScrollTrigger = win.ScrollTrigger as Record<string, unknown> | undefined;
      if (ScrollTrigger && typeof ScrollTrigger.getAll === 'function') {
        const triggers = ScrollTrigger.getAll() as Array<
          Record<string, unknown>
        >;
        triggers.forEach((st) => {
          if (st.trigger === element || st.pin === element) {
            result.scrollTriggers.push({
              start: st.start as string | number | undefined,
              end: st.end as string | number | undefined,
              scrub: st.scrub as boolean | number | undefined,
              pin: !!st.pin,
              progress: typeof st.progress === 'number' ? st.progress : 0,
            });
          }
        });
      }

      return result;
    }, selector);
  }

  /**
   * Inject GSAP call tracer to capture calls during scroll
   */
  async injectTracer(): Promise<void> {
    await this.page.evaluate(() => {
      const win = window as unknown as Record<string, unknown>;
      win.__gsapTraces = [];

      const gsap = win.gsap as Record<string, unknown> | undefined;
      if (gsap) {
        const methods = ['to', 'from', 'fromTo', 'set'] as const;
        methods.forEach((method) => {
          const original = gsap[method] as ((...args: unknown[]) => unknown) | undefined;
          if (typeof original === 'function') {
            gsap[method] = function (...args: unknown[]) {
              (win.__gsapTraces as unknown[]).push({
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
  }

  /**
   * Get captured GSAP traces
   */
  async getTraces(): Promise<
    Array<{
      method: string;
      target: string;
      vars: string;
      scrollY: number;
      timestamp: number;
    }>
  > {
    return this.page.evaluate(() => {
      const win = window as unknown as Record<string, unknown>;
      return (win.__gsapTraces as Array<{
        method: string;
        target: string;
        vars: string;
        scrollY: number;
        timestamp: number;
      }>) || [];
    });
  }
}
