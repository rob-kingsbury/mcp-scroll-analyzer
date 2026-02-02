/**
 * Code exporter - generates replicable code from analysis
 */

import type { AnalysisResult } from '../types.js';

export type Framework = 'vanilla' | 'react' | 'vue';

export function exportReplicableCode(
  analysis: AnalysisResult,
  framework: Framework = 'vanilla'
): string {
  const { extraction } = analysis;

  switch (framework) {
    case 'react':
      return generateReactCode(extraction);
    case 'vue':
      return generateVueCode(extraction);
    default:
      return generateVanillaCode(extraction);
  }
}

function generateVanillaCode(
  extraction: AnalysisResult['extraction']
): string {
  const hasLenis = !!extraction.lenisConfig;
  const gsapSnippets = extraction.gsapCalls.slice(0, 10).map(c => c.source);

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>Replicated Animation</title>
  <script src="https://cdnjs.cloudflare.com/ajax/libs/gsap/3.12.5/gsap.min.js"><\/script>
  <script src="https://cdnjs.cloudflare.com/ajax/libs/gsap/3.12.5/ScrollTrigger.min.js"><\/script>
  ${hasLenis ? '<script src="https://unpkg.com/lenis@1.1.13/dist/lenis.min.js"><\\/script>' : ''}
  <style>
    * { margin: 0; padding: 0; box-sizing: border-box; }
    body { min-height: 300vh; font-family: system-ui, sans-serif; }
    .section { height: 100vh; display: flex; align-items: center; justify-content: center; }
    .animated-element {
      width: 200px;
      height: 200px;
      background: linear-gradient(135deg, #667eea 0%, #764ba2 100%);
      border-radius: 20px;
    }
  </style>
</head>
<body>
  <section class="section">
    <div class="animated-element"></div>
  </section>
  <section class="section">
    <div class="animated-element"></div>
  </section>
  <section class="section">
    <div class="animated-element"></div>
  </section>

  <script>
    gsap.registerPlugin(ScrollTrigger);

    ${hasLenis ? `// Lenis smooth scroll
    const lenis = new Lenis({
      duration: ${extraction.lenisConfig?.duration || 1.2},
      smoothWheel: ${extraction.lenisConfig?.smoothWheel !== false},
    });

    lenis.on('scroll', ScrollTrigger.update);
    gsap.ticker.add((time) => lenis.raf(time * 1000));
    gsap.ticker.lagSmoothing(0);
    ` : ''}

    // Extracted animations
    ${gsapSnippets.join('\n\n    ') || '// No GSAP code extracted'}
  <\/script>
</body>
</html>`;
}

function generateReactCode(
  extraction: AnalysisResult['extraction']
): string {
  const hasLenis = !!extraction.lenisConfig;
  const gsapSnippets = extraction.gsapCalls.slice(0, 10).map(c => c.source);

  return `import { useEffect, useRef } from 'react';
import gsap from 'gsap';
import { ScrollTrigger } from 'gsap/ScrollTrigger';
${hasLenis ? "import Lenis from 'lenis';" : ''}

gsap.registerPlugin(ScrollTrigger);

export default function AnimatedComponent() {
  const containerRef = useRef(null);
  ${hasLenis ? 'const lenisRef = useRef(null);' : ''}

  useEffect(() => {
    const ctx = gsap.context(() => {
      ${hasLenis ? `// Lenis smooth scroll
      lenisRef.current = new Lenis({
        duration: ${extraction.lenisConfig?.duration || 1.2},
        smoothWheel: ${extraction.lenisConfig?.smoothWheel !== false},
      });

      lenisRef.current.on('scroll', ScrollTrigger.update);
      gsap.ticker.add((time) => lenisRef.current.raf(time * 1000));
      gsap.ticker.lagSmoothing(0);
      ` : ''}

      // Extracted animations
      ${gsapSnippets.join('\n      ') || '// No GSAP code extracted'}
    }, containerRef);

    return () => {
      ctx.revert();
      ${hasLenis ? 'lenisRef.current?.destroy();' : ''}
    };
  }, []);

  return (
    <div ref={containerRef} style={{ minHeight: '300vh' }}>
      <section style={{ height: '100vh', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
        <div className="animated-element" style={{
          width: 200,
          height: 200,
          background: 'linear-gradient(135deg, #667eea 0%, #764ba2 100%)',
          borderRadius: 20,
        }} />
      </section>
      <section style={{ height: '100vh', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
        <div className="animated-element" style={{
          width: 200,
          height: 200,
          background: 'linear-gradient(135deg, #667eea 0%, #764ba2 100%)',
          borderRadius: 20,
        }} />
      </section>
    </div>
  );
}`;
}

function generateVueCode(
  extraction: AnalysisResult['extraction']
): string {
  const hasLenis = !!extraction.lenisConfig;
  const gsapSnippets = extraction.gsapCalls.slice(0, 10).map(c => c.source);

  return `<template>
  <div ref="container" style="min-height: 300vh">
    <section class="section">
      <div class="animated-element" />
    </section>
    <section class="section">
      <div class="animated-element" />
    </section>
  </div>
</template>

<script setup>
import { ref, onMounted, onUnmounted } from 'vue';
import gsap from 'gsap';
import { ScrollTrigger } from 'gsap/ScrollTrigger';
${hasLenis ? "import Lenis from 'lenis';" : ''}

gsap.registerPlugin(ScrollTrigger);

const container = ref(null);
${hasLenis ? 'let lenis = null;' : ''}
let ctx = null;

onMounted(() => {
  ctx = gsap.context(() => {
    ${hasLenis ? `// Lenis smooth scroll
    lenis = new Lenis({
      duration: ${extraction.lenisConfig?.duration || 1.2},
      smoothWheel: ${extraction.lenisConfig?.smoothWheel !== false},
    });

    lenis.on('scroll', ScrollTrigger.update);
    gsap.ticker.add((time) => lenis.raf(time * 1000));
    gsap.ticker.lagSmoothing(0);
    ` : ''}

    // Extracted animations
    ${gsapSnippets.join('\n    ') || '// No GSAP code extracted'}
  }, container.value);
});

onUnmounted(() => {
  ctx?.revert();
  ${hasLenis ? 'lenis?.destroy();' : ''}
});
</script>

<style scoped>
.section {
  height: 100vh;
  display: flex;
  align-items: center;
  justify-content: center;
}

.animated-element {
  width: 200px;
  height: 200px;
  background: linear-gradient(135deg, #667eea 0%, #764ba2 100%);
  border-radius: 20px;
}
</style>`;
}
