/**
 * CSS animation extraction via CSSOM
 *
 * This preserves the working CSS extraction from the original code.
 * Uses proper CSSOM traversal rather than regex.
 */

import type { Page } from 'playwright';
import type { CSSKeyframe, CSSAnimatedElement, CSSTransition } from '../types.js';

export interface CSSExtractionResult {
  keyframes: CSSKeyframe[];
  animatedElements: CSSAnimatedElement[];
  transitions: CSSTransition[];
}

/**
 * Extract CSS animations from the page via CSSOM
 */
export async function extractCSSAnimations(page: Page): Promise<CSSExtractionResult> {
  return page.evaluate(() => {
    const results: CSSExtractionResult = {
      keyframes: [],
      animatedElements: [],
      transitions: [],
    };

    // Extract keyframes from stylesheets
    for (const sheet of Array.from(document.styleSheets)) {
      try {
        for (const rule of Array.from(sheet.cssRules || [])) {
          if (rule instanceof CSSKeyframesRule) {
            let rulesText = '';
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
    document.querySelectorAll('*').forEach((el) => {
      const style = getComputedStyle(el);

      // Check for CSS animations
      if (style.animationName && style.animationName !== 'none') {
        const selector = getSelector(el);
        results.animatedElements.push({
          selector,
          animation: `${style.animationName} ${style.animationDuration} ${style.animationTimingFunction}`,
          duration: style.animationDuration,
          timingFunction: style.animationTimingFunction,
        });
      }

      // Check for CSS transitions
      if (style.transition && style.transition !== 'all 0s ease 0s') {
        const selector = getSelector(el);
        results.transitions.push({
          selector,
          transition: style.transition,
        });
      }
    });

    function getSelector(el: Element): string {
      if (el.id) return `#${el.id}`;
      if (el.className && typeof el.className === 'string') {
        const firstClass = el.className.split(' ')[0];
        if (firstClass) return `.${firstClass}`;
      }
      return el.tagName.toLowerCase();
    }

    return results;
  });
}

/**
 * CSS Extractor class for consistency with other extractors
 */
export class CSSExtractor {
  constructor(private page: Page) {}

  async extract(): Promise<CSSExtractionResult> {
    return extractCSSAnimations(this.page);
  }
}
