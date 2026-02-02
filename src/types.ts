/**
 * Core type definitions for MCP Scroll Analyzer
 */

// ============================================================================
// GSAP Types
// ============================================================================

export interface GSAPCall {
  /** Method type: to, from, fromTo, set, timeline */
  type: 'to' | 'from' | 'fromTo' | 'set' | 'timeline';
  /** CSS selector or element reference as string */
  target: string;
  /** Animation variables/config */
  vars: Record<string, unknown>;
  /** ScrollTrigger config if present */
  scrollTrigger?: ScrollTriggerConfig;
  /** Source code location */
  location: { start: number; end: number; line?: number };
  /** Raw source code of the call */
  source: string;
}

export interface ScrollTriggerConfig {
  trigger?: string;
  start?: string | number;
  end?: string | number;
  scrub?: boolean | number | { smoothing?: number };
  pin?: boolean | string;
  markers?: boolean;
  toggleActions?: string;
  onEnter?: string;
  onLeave?: string;
  onEnterBack?: string;
  onLeaveBack?: string;
}

export interface GSAPTimeline {
  id?: string;
  config: Record<string, unknown>;
  children: GSAPCall[];
  scrollTrigger?: ScrollTriggerConfig;
  source: string;
}

// ============================================================================
// Lenis Types
// ============================================================================

export interface LenisConfig {
  duration?: number;
  easing?: string;
  orientation?: 'vertical' | 'horizontal';
  gestureOrientation?: 'vertical' | 'horizontal' | 'both';
  smoothWheel?: boolean;
  wheelMultiplier?: number;
  touchMultiplier?: number;
  infinite?: boolean;
  source: string;
}

export interface LenisState {
  scroll: number;
  velocity: number;
  isScrolling: boolean;
}

// ============================================================================
// CSS Animation Types
// ============================================================================

export interface CSSKeyframe {
  name: string;
  rules: string;
}

export interface CSSAnimatedElement {
  selector: string;
  animation: string;
  duration?: string;
  timingFunction?: string;
}

export interface CSSTransition {
  selector: string;
  transition: string;
}

// ============================================================================
// Analysis Types
// ============================================================================

export interface ScrollFrame {
  scrollY: number;
  scrollPercent: number;
  timestamp: number;
  screenshotPath?: string;
  activeAnimations: AnimationInfo[];
  visibleElements: ElementInfo[];
}

export interface AnimationInfo {
  selector: string;
  properties: Record<string, string>;
  gsapData?: {
    duration: number;
    ease: string;
    fromVars?: Record<string, unknown>;
    toVars?: Record<string, unknown>;
    timeline?: string;
  };
  scrollTriggerData?: ScrollTriggerConfig & { progress?: number };
}

export interface ElementInfo {
  selector: string;
  tagName: string;
  classList: string[];
  boundingRect: { x: number; y: number; width: number; height: number };
  computedStyles: Record<string, string>;
}

export interface InteractionEvent {
  type: 'click' | 'scroll' | 'hover' | 'type';
  timestamp: number;
  x?: number;
  y?: number;
  scrollY?: number;
  target?: string;
  value?: string;
}

export interface StyleChange {
  scrollY: number;
  property: string;
  from: string;
  to: string;
}

// ============================================================================
// Extraction Results
// ============================================================================

export interface ExtractionResult {
  gsapCalls: GSAPCall[];
  timelines: GSAPTimeline[];
  scrollTriggers: ScrollTriggerConfig[];
  lenisConfig: LenisConfig | null;
  cssKeyframes: CSSKeyframe[];
  cssAnimations: CSSAnimatedElement[];
  cssTransitions: CSSTransition[];
  errors: ExtractionError[];
}

export interface ExtractionError {
  type: 'parse' | 'fetch' | 'cors' | 'unknown';
  message: string;
  source?: string;
}

// ============================================================================
// Analysis Result (Full Report)
// ============================================================================

export interface AnalysisResult {
  url: string;
  analyzedAt: string;
  totalHeight: number;
  viewportHeight: number;
  frames: ScrollFrame[];
  extraction: ExtractionResult;
  interactions: InteractionEvent[];
  recordingPath?: string;
  screenshots: string[];
}

// ============================================================================
// Browser Configuration
// ============================================================================

export interface BrowserConfig {
  viewport: { width: number; height: number };
  outputDir: string;
  headless: boolean;
  timeout?: number;
}

export interface PageState {
  url: string;
  totalHeight: number;
  viewportHeight: number;
  scrollY: number;
  scrollPercent: number;
}

// ============================================================================
// Report Types
// ============================================================================

export type ReportFormat = 'json' | 'markdown' | 'html';

export interface ReportOptions {
  format: ReportFormat;
  includeScreenshots: boolean;
  includeSourceCode: boolean;
  maxCodeSnippets: number;
}

// ============================================================================
// CLI Types
// ============================================================================

export interface CLIOptions {
  output: string;
  format: ReportFormat;
  headless: boolean;
  width: number;
  height: number;
  timeout: number;
}
