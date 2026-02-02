/**
 * Unit tests for AST-based extractors
 */

import { describe, it, expect } from 'vitest';
import { GSAPExtractor, extractGsapCalls } from '../src/extractors/gsap-extractor.js';
import { LenisExtractor } from '../src/extractors/lenis-extractor.js';
import * as fs from 'fs';
import * as path from 'path';

const fixturesDir = path.join(process.cwd(), 'tests', 'fixtures');

describe('GSAPExtractor', () => {
  describe('simple calls', () => {
    it('extracts gsap.to() call', () => {
      const code = `gsap.to(".box", { x: 100, duration: 1 });`;
      const extractor = new GSAPExtractor();
      const result = extractor.extract(code);

      expect(result.calls).toHaveLength(1);
      expect(result.calls[0].type).toBe('to');
      expect(result.calls[0].target).toBe('.box');
      expect(result.calls[0].vars.x).toBe(100);
      expect(result.calls[0].vars.duration).toBe(1);
    });

    it('extracts gsap.from() call', () => {
      const code = `gsap.from(".title", { opacity: 0, y: 50 });`;
      const extractor = new GSAPExtractor();
      const result = extractor.extract(code);

      expect(result.calls).toHaveLength(1);
      expect(result.calls[0].type).toBe('from');
      expect(result.calls[0].target).toBe('.title');
    });

    it('extracts gsap.set() call', () => {
      const code = `gsap.set(".hidden", { visibility: "hidden" });`;
      const extractor = new GSAPExtractor();
      const result = extractor.extract(code);

      expect(result.calls).toHaveLength(1);
      expect(result.calls[0].type).toBe('set');
      expect(result.calls[0].vars.visibility).toBe('hidden');
    });

    it('extracts multiple calls', () => {
      const code = fs.readFileSync(path.join(fixturesDir, 'gsap-simple.js'), 'utf-8');
      const extractor = new GSAPExtractor();
      const result = extractor.extract(code);

      expect(result.calls.length).toBeGreaterThanOrEqual(3);
    });
  });

  describe('nested ScrollTrigger', () => {
    it('extracts nested scrollTrigger config correctly', () => {
      const code = `
        gsap.to(".box", {
          y: 100,
          scrollTrigger: {
            trigger: ".box",
            start: "top 80%",
            end: "bottom 20%",
            scrub: { smoothing: 0.5 }
          }
        });
      `;
      const extractor = new GSAPExtractor();
      const result = extractor.extract(code);

      expect(result.calls).toHaveLength(1);
      expect(result.calls[0].scrollTrigger).toBeDefined();
      expect(result.calls[0].scrollTrigger?.trigger).toBe('.box');
      expect(result.calls[0].scrollTrigger?.start).toBe('top 80%');
      expect(result.calls[0].scrollTrigger?.end).toBe('bottom 20%');
    });

    it('handles complex nested fixture', () => {
      const code = fs.readFileSync(path.join(fixturesDir, 'gsap-nested.js'), 'utf-8');
      const extractor = new GSAPExtractor();
      const result = extractor.extract(code);

      // Should find at least 1 GSAP call and 1 timeline
      expect(result.calls.length).toBeGreaterThanOrEqual(1);
      expect(result.timelines.length).toBeGreaterThanOrEqual(1);

      // Should extract scrollTriggers
      expect(result.scrollTriggers.length).toBeGreaterThanOrEqual(1);
    });
  });

  describe('timelines', () => {
    it('extracts gsap.timeline() with scrollTrigger', () => {
      const code = `
        gsap.timeline({
          scrollTrigger: {
            trigger: ".section",
            start: "top top",
            pin: true
          }
        }).to(".box", { x: 100 });
      `;
      const extractor = new GSAPExtractor();
      const result = extractor.extract(code);

      expect(result.timelines).toHaveLength(1);
      expect(result.timelines[0].scrollTrigger).toBeDefined();
      expect(result.timelines[0].scrollTrigger?.pin).toBe(true);
    });
  });

  describe('error handling', () => {
    it('handles invalid JavaScript gracefully', () => {
      const code = `this is not { valid javascript`;
      const extractor = new GSAPExtractor();
      const result = extractor.extract(code);

      // Should not throw, but should have errors
      expect(result.errors.length).toBeGreaterThan(0);
    });

    it('handles empty input', () => {
      const code = '';
      const extractor = new GSAPExtractor();
      const result = extractor.extract(code);

      expect(result.calls).toHaveLength(0);
      expect(result.errors).toHaveLength(0);
    });
  });

  describe('convenience function', () => {
    it('extractGsapCalls returns calls array', () => {
      const code = `gsap.to(".box", { x: 100 });`;
      const calls = extractGsapCalls(code);

      expect(calls).toHaveLength(1);
      expect(calls[0].type).toBe('to');
    });
  });
});

describe('LenisExtractor', () => {
  it('extracts new Lenis() constructor', () => {
    const code = `
      const lenis = new Lenis({
        duration: 1.2,
        smoothWheel: true
      });
    `;
    const extractor = new LenisExtractor();
    const result = extractor.extract(code);

    expect(result.configs).toHaveLength(1);
    expect(result.configs[0].duration).toBe(1.2);
    expect(result.configs[0].smoothWheel).toBe(true);
  });

  it('extracts from fixture file', () => {
    const code = fs.readFileSync(path.join(fixturesDir, 'lenis-config.js'), 'utf-8');
    const extractor = new LenisExtractor();
    const result = extractor.extract(code);

    expect(result.configs.length).toBeGreaterThanOrEqual(1);
    expect(result.configs[0].duration).toBe(1.2);
    expect(result.configs[0].orientation).toBe('vertical');
  });

  it('handles code without Lenis', () => {
    const code = `const x = 1;`;
    const extractor = new LenisExtractor();
    const result = extractor.extract(code);

    expect(result.configs).toHaveLength(0);
  });
});

describe('Edge cases', () => {
  it('handles template literals in selectors', () => {
    const code = 'gsap.to(`#box-${id}`, { x: 100 });';
    const extractor = new GSAPExtractor();
    const result = extractor.extract(code);

    expect(result.calls).toHaveLength(1);
    // Template literal should be preserved
    expect(result.calls[0].target).toContain('`');
  });

  it('handles variable references in selectors', () => {
    const code = 'gsap.to(myElement, { x: 100 });';
    const extractor = new GSAPExtractor();
    const result = extractor.extract(code);

    expect(result.calls).toHaveLength(1);
    expect(result.calls[0].target).toBe('myElement');
  });

  it('handles array selectors', () => {
    const code = 'gsap.to([".box", ".circle"], { x: 100 });';
    const extractor = new GSAPExtractor();
    const result = extractor.extract(code);

    expect(result.calls).toHaveLength(1);
    expect(result.calls[0].target).toContain('.box');
    expect(result.calls[0].target).toContain('.circle');
  });
});
