/**
 * AST-based GSAP code extraction using Acorn
 *
 * This replaces the fragile regex patterns that fail on nested objects.
 */

import * as acorn from 'acorn';
import * as walk from 'acorn-walk';
import type { GSAPCall, GSAPTimeline, ScrollTriggerConfig } from '../types.js';

// Extend acorn types for our needs
interface AcornNode extends acorn.Node {
  start: number;
  end: number;
}

interface CallExpressionNode extends AcornNode {
  type: 'CallExpression';
  callee: MemberExpressionNode | IdentifierNode | AcornNode;
  arguments: AcornNode[];
}

interface MemberExpressionNode extends AcornNode {
  type: 'MemberExpression';
  object: IdentifierNode | MemberExpressionNode | AcornNode;
  property: IdentifierNode;
}

interface IdentifierNode extends AcornNode {
  type: 'Identifier';
  name: string;
}

interface ObjectExpressionNode extends AcornNode {
  type: 'ObjectExpression';
  properties: PropertyNode[];
}

interface PropertyNode extends AcornNode {
  type: 'Property';
  key: IdentifierNode | LiteralNode;
  value: AcornNode;
}

interface LiteralNode extends AcornNode {
  type: 'Literal';
  value: string | number | boolean | null;
  raw: string;
}

interface ArrayExpressionNode extends AcornNode {
  type: 'ArrayExpression';
  elements: (AcornNode | null)[];
}

export interface ExtractionOptions {
  includeSource: boolean;
  parseMinified: boolean;
}

const GSAP_METHODS = ['to', 'from', 'fromTo', 'set', 'timeline'] as const;
const SCROLLTRIGGER_METHODS = ['create', 'batch', 'defaults', 'scrollerProxy'] as const;

export class GSAPExtractor {
  private calls: GSAPCall[] = [];
  private timelines: GSAPTimeline[] = [];
  private scrollTriggers: ScrollTriggerConfig[] = [];
  private sourceCode: string = '';
  private errors: Array<{ message: string; source?: string }> = [];

  /**
   * Extract GSAP calls from JavaScript source code
   */
  extract(
    code: string,
    options: ExtractionOptions = { includeSource: true, parseMinified: true }
  ): {
    calls: GSAPCall[];
    timelines: GSAPTimeline[];
    scrollTriggers: ScrollTriggerConfig[];
    errors: Array<{ message: string; source?: string }>;
  } {
    this.calls = [];
    this.timelines = [];
    this.scrollTriggers = [];
    this.sourceCode = code;
    this.errors = [];

    // Skip very short code
    if (code.trim().length < 10) {
      return this.getResults();
    }

    // Try AST parsing first
    try {
      const ast = acorn.parse(code, {
        ecmaVersion: 'latest',
        sourceType: 'module',
        locations: true,
        allowHashBang: true,
        // Be lenient with syntax errors
        onComment: () => {},
      });

      walk.simple(ast, {
        CallExpression: (node: acorn.Node) => {
          this.handleCallExpression(node as CallExpressionNode, options);
        },
      });
    } catch (parseError) {
      // AST parsing failed - try fallback regex for partial extraction
      if (options.parseMinified) {
        this.fallbackRegexExtract(code);
      }
      this.errors.push({
        message: `AST parse failed: ${parseError instanceof Error ? parseError.message : String(parseError)}`,
        source: code.slice(0, 100),
      });
    }

    return this.getResults();
  }

  private getResults() {
    return {
      calls: this.calls,
      timelines: this.timelines,
      scrollTriggers: this.scrollTriggers,
      errors: this.errors,
    };
  }

  /**
   * Handle a CallExpression node
   */
  private handleCallExpression(
    node: CallExpressionNode,
    options: ExtractionOptions
  ): void {
    // Check for gsap.to(), gsap.from(), etc.
    if (this.isGsapMethodCall(node)) {
      const call = this.parseGsapCall(node, options);
      if (call) {
        this.calls.push(call);
        // Extract ScrollTrigger from vars if present
        if (call.scrollTrigger) {
          this.scrollTriggers.push(call.scrollTrigger);
        }
      }
    }

    // Check for gsap.timeline()
    if (this.isGsapTimeline(node)) {
      const timeline = this.parseTimeline(node, options);
      if (timeline) {
        this.timelines.push(timeline);
      }
    }

    // Check for ScrollTrigger.create()
    if (this.isScrollTriggerCreate(node)) {
      const config = this.parseScrollTriggerCreate(node);
      if (config) {
        this.scrollTriggers.push(config);
      }
    }
  }

  /**
   * Check if node is a GSAP method call like gsap.to()
   */
  private isGsapMethodCall(node: CallExpressionNode): boolean {
    if (node.callee.type !== 'MemberExpression') return false;

    const callee = node.callee as MemberExpressionNode;
    const object = callee.object;
    const property = callee.property;

    // gsap.to(), gsap.from(), etc.
    if (
      object.type === 'Identifier' &&
      (object as IdentifierNode).name === 'gsap' &&
      property.type === 'Identifier' &&
      GSAP_METHODS.includes(property.name as (typeof GSAP_METHODS)[number])
    ) {
      return property.name !== 'timeline'; // timeline handled separately
    }

    return false;
  }

  /**
   * Check if node is gsap.timeline()
   */
  private isGsapTimeline(node: CallExpressionNode): boolean {
    if (node.callee.type !== 'MemberExpression') return false;

    const callee = node.callee as MemberExpressionNode;
    const object = callee.object;
    const property = callee.property;

    return (
      object.type === 'Identifier' &&
      (object as IdentifierNode).name === 'gsap' &&
      property.type === 'Identifier' &&
      property.name === 'timeline'
    );
  }

  /**
   * Check if node is ScrollTrigger.create()
   */
  private isScrollTriggerCreate(node: CallExpressionNode): boolean {
    if (node.callee.type !== 'MemberExpression') return false;

    const callee = node.callee as MemberExpressionNode;
    const object = callee.object;
    const property = callee.property;

    return (
      object.type === 'Identifier' &&
      (object as IdentifierNode).name === 'ScrollTrigger' &&
      property.type === 'Identifier' &&
      SCROLLTRIGGER_METHODS.includes(
        property.name as (typeof SCROLLTRIGGER_METHODS)[number]
      )
    );
  }

  /**
   * Parse a GSAP method call into structured data
   */
  private parseGsapCall(
    node: CallExpressionNode,
    options: ExtractionOptions
  ): GSAPCall | null {
    const callee = node.callee as MemberExpressionNode;
    const method = callee.property.name as GSAPCall['type'];

    // Extract target (first argument)
    const targetArg = node.arguments[0];
    const target = this.extractTarget(targetArg);

    // Extract vars (second argument for to/from/set, third for fromTo)
    const varsIndex = method === 'fromTo' ? 2 : 1;
    const varsArg = node.arguments[varsIndex];
    const vars = this.extractObjectValue(varsArg);

    // Extract scrollTrigger from vars if present
    const scrollTrigger = this.extractScrollTriggerFromVars(vars);

    return {
      type: method,
      target,
      vars,
      scrollTrigger,
      location: {
        start: node.start,
        end: node.end,
      },
      source: options.includeSource
        ? this.sourceCode.slice(node.start, node.end)
        : '',
    };
  }

  /**
   * Parse a gsap.timeline() call
   */
  private parseTimeline(
    node: CallExpressionNode,
    options: ExtractionOptions
  ): GSAPTimeline | null {
    const configArg = node.arguments[0];
    const config = this.extractObjectValue(configArg);
    const scrollTrigger = this.extractScrollTriggerFromVars(config);

    return {
      config,
      children: [], // Would need to trace chained .to() calls
      scrollTrigger,
      source: options.includeSource
        ? this.sourceCode.slice(node.start, node.end)
        : '',
    };
  }

  /**
   * Parse ScrollTrigger.create() call
   */
  private parseScrollTriggerCreate(
    node: CallExpressionNode
  ): ScrollTriggerConfig | null {
    const configArg = node.arguments[0];
    if (!configArg) return null;

    const config = this.extractObjectValue(configArg);
    return this.normalizeScrollTriggerConfig(config);
  }

  /**
   * Extract target from first argument (can be string, element ref, or array)
   */
  private extractTarget(node: AcornNode | undefined): string {
    if (!node) return 'unknown';

    switch (node.type) {
      case 'Literal':
        return String((node as LiteralNode).value);

      case 'TemplateLiteral':
        // For template literals, extract the raw source
        return this.sourceCode.slice(node.start, node.end);

      case 'Identifier':
        return (node as IdentifierNode).name;

      case 'ArrayExpression':
        return this.sourceCode.slice(node.start, node.end);

      case 'MemberExpression':
        return this.sourceCode.slice(node.start, node.end);

      default:
        return this.sourceCode.slice(node.start, node.end);
    }
  }

  /**
   * Extract object value from ObjectExpression node
   */
  private extractObjectValue(node: AcornNode | undefined): Record<string, unknown> {
    if (!node || node.type !== 'ObjectExpression') {
      return {};
    }

    const obj: Record<string, unknown> = {};
    const objNode = node as ObjectExpressionNode;

    for (const prop of objNode.properties) {
      if (prop.type !== 'Property') continue;

      const key = this.getPropertyKey(prop);
      if (!key) continue;

      obj[key] = this.extractValue(prop.value);
    }

    return obj;
  }

  /**
   * Get property key as string
   */
  private getPropertyKey(prop: PropertyNode): string | null {
    if (prop.key.type === 'Identifier') {
      return prop.key.name;
    }
    if (prop.key.type === 'Literal') {
      return String((prop.key as LiteralNode).value);
    }
    return null;
  }

  /**
   * Extract a value from any AST node
   */
  private extractValue(node: AcornNode): unknown {
    switch (node.type) {
      case 'Literal':
        return (node as LiteralNode).value;

      case 'Identifier':
        return `{{${(node as IdentifierNode).name}}}`; // Mark as variable reference

      case 'ObjectExpression':
        return this.extractObjectValue(node);

      case 'ArrayExpression': {
        const arr = node as ArrayExpressionNode;
        return arr.elements
          .filter((el): el is AcornNode => el !== null)
          .map((el) => this.extractValue(el));
      }

      case 'UnaryExpression':
      case 'BinaryExpression':
      case 'CallExpression':
      case 'ArrowFunctionExpression':
      case 'FunctionExpression':
        // For complex expressions, return the source code
        return `{{${this.sourceCode.slice(node.start, node.end)}}}`;

      case 'TemplateLiteral':
        return this.sourceCode.slice(node.start, node.end);

      default:
        return this.sourceCode.slice(node.start, node.end);
    }
  }

  /**
   * Extract scrollTrigger config from vars object
   */
  private extractScrollTriggerFromVars(
    vars: Record<string, unknown>
  ): ScrollTriggerConfig | undefined {
    const st = vars.scrollTrigger;
    if (!st || typeof st !== 'object') return undefined;

    return this.normalizeScrollTriggerConfig(st as Record<string, unknown>);
  }

  /**
   * Normalize a ScrollTrigger config object
   */
  private normalizeScrollTriggerConfig(
    config: Record<string, unknown>
  ): ScrollTriggerConfig {
    return {
      trigger: config.trigger as string | undefined,
      start: config.start as string | number | undefined,
      end: config.end as string | number | undefined,
      scrub: config.scrub as boolean | number | undefined,
      pin: config.pin as boolean | string | undefined,
      markers: config.markers as boolean | undefined,
      toggleActions: config.toggleActions as string | undefined,
    };
  }

  /**
   * Fallback regex extraction for code that fails AST parsing
   * This is less accurate but better than nothing for minified code
   */
  private fallbackRegexExtract(code: string): void {
    // Pattern for gsap.to/from/fromTo/set calls
    const gsapPattern =
      /gsap\.(to|from|fromTo|set)\s*\(\s*(['"`][\s\S]*?['"`]|[\w.[\]]+)\s*,/g;

    let match;
    while ((match = gsapPattern.exec(code)) !== null) {
      const method = match[1] as GSAPCall['type'];
      const target = match[2].replace(/['"`]/g, '');

      // Try to find the end of this call (rough heuristic)
      let depth = 1;
      let end = match.index + match[0].length;
      while (depth > 0 && end < code.length) {
        if (code[end] === '(') depth++;
        if (code[end] === ')') depth--;
        end++;
      }

      this.calls.push({
        type: method,
        target,
        vars: {},
        location: { start: match.index, end },
        source: code.slice(match.index, end),
      });
    }

    // Pattern for ScrollTrigger.create
    const stPattern = /ScrollTrigger\.create\s*\(/g;
    while ((match = stPattern.exec(code)) !== null) {
      this.scrollTriggers.push({
        trigger: 'unknown (from minified code)',
      });
    }
  }
}

/**
 * Convenience function for one-off extraction
 */
export function extractGsapCalls(
  code: string,
  options?: ExtractionOptions
): GSAPCall[] {
  const extractor = new GSAPExtractor();
  return extractor.extract(code, options).calls;
}

/**
 * Extract all animation-related code from source
 */
export function extractAnimations(code: string): {
  calls: GSAPCall[];
  timelines: GSAPTimeline[];
  scrollTriggers: ScrollTriggerConfig[];
  errors: Array<{ message: string; source?: string }>;
} {
  const extractor = new GSAPExtractor();
  return extractor.extract(code);
}
