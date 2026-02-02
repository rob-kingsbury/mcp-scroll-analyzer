/**
 * Zod schemas for MCP tool input validation
 */

import { z } from 'zod';

// ============================================================================
// Common Schemas
// ============================================================================

export const ViewportSchema = z.object({
  width: z.number().min(320).max(3840).default(1920),
  height: z.number().min(240).max(2160).default(1080),
});

export const ScrollRangeSchema = z.object({
  start: z.number().min(0).max(100).default(0),
  end: z.number().min(0).max(100).default(100),
});

// ============================================================================
// Tool Input Schemas
// ============================================================================

export const OpenPageInputSchema = z.object({
  url: z.string().url('Must be a valid URL'),
  viewport: ViewportSchema.optional(),
  waitForAnimations: z.boolean().default(true),
});

export const ScrollAndRecordInputSchema = z.object({
  scrollSpeed: z.number().min(10).max(500).default(100),
  stepDelay: z.number().min(10).max(1000).default(100),
  captureScreenshots: z.boolean().default(true),
  recordVideo: z.boolean().default(true),
});

export const ExtractAnimationCodeInputSchema = z.object({
  includeExternalScripts: z.boolean().default(true),
});

export const InteractWithPageInputSchema = z.object({
  action: z.enum(['click', 'hover', 'scroll_to', 'type']),
  selector: z.string().min(1, 'Selector is required'),
  value: z.string().optional(),
  waitAfter: z.number().min(0).max(10000).default(1000),
});

export const GetElementAnimationsInputSchema = z.object({
  selector: z.string().min(1, 'Selector is required'),
});

export const CaptureCurrentStateInputSchema = z.object({
  filename: z.string().optional(),
});

export const GenerateReportInputSchema = z.object({
  format: z.enum(['json', 'markdown', 'html']).default('markdown'),
});

export const SetOutputDirectoryInputSchema = z.object({
  path: z.string().min(1, 'Path is required'),
});

export const DeepScriptAnalysisInputSchema = z.object({
  includeMinified: z.boolean().default(false),
});

export const WatchElementInputSchema = z.object({
  selector: z.string().min(1, 'Selector is required'),
  duration: z.number().min(100).max(60000).default(5000),
  scrollThrough: z.boolean().default(true),
});

export const TraceAnimationExecutionInputSchema = z.object({
  scrollRange: ScrollRangeSchema.optional(),
});

export const ExportReplicableCodeInputSchema = z.object({
  targetElement: z.string().optional(),
  framework: z.enum(['vanilla', 'react', 'vue']).default('vanilla'),
});

// Empty schemas for tools with no inputs
export const EmptyInputSchema = z.object({});

// ============================================================================
// Type exports from schemas
// ============================================================================

export type OpenPageInput = z.infer<typeof OpenPageInputSchema>;
export type ScrollAndRecordInput = z.infer<typeof ScrollAndRecordInputSchema>;
export type ExtractAnimationCodeInput = z.infer<typeof ExtractAnimationCodeInputSchema>;
export type InteractWithPageInput = z.infer<typeof InteractWithPageInputSchema>;
export type GetElementAnimationsInput = z.infer<typeof GetElementAnimationsInputSchema>;
export type CaptureCurrentStateInput = z.infer<typeof CaptureCurrentStateInputSchema>;
export type GenerateReportInput = z.infer<typeof GenerateReportInputSchema>;
export type SetOutputDirectoryInput = z.infer<typeof SetOutputDirectoryInputSchema>;
export type DeepScriptAnalysisInput = z.infer<typeof DeepScriptAnalysisInputSchema>;
export type WatchElementInput = z.infer<typeof WatchElementInputSchema>;
export type TraceAnimationExecutionInput = z.infer<typeof TraceAnimationExecutionInputSchema>;
export type ExportReplicableCodeInput = z.infer<typeof ExportReplicableCodeInputSchema>;
