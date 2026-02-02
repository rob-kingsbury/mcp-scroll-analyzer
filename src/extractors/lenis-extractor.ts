/**
 * AST-based Lenis code extraction
 */

import * as acorn from 'acorn';
import * as walk from 'acorn-walk';
import type { LenisConfig } from '../types.js';

interface AcornNode extends acorn.Node {
  start: number;
  end: number;
}

interface NewExpressionNode extends AcornNode {
  type: 'NewExpression';
  callee: IdentifierNode | AcornNode;
  arguments: AcornNode[];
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
}

export class LenisExtractor {
  private configs: LenisConfig[] = [];
  private sourceCode: string = '';
  private errors: Array<{ message: string; source?: string }> = [];

  /**
   * Extract Lenis configurations from JavaScript source code
   */
  extract(code: string): {
    configs: LenisConfig[];
    errors: Array<{ message: string; source?: string }>;
  } {
    this.configs = [];
    this.sourceCode = code;
    this.errors = [];

    if (code.trim().length < 10) {
      return { configs: this.configs, errors: this.errors };
    }

    try {
      const ast = acorn.parse(code, {
        ecmaVersion: 'latest',
        sourceType: 'module',
        locations: true,
        allowHashBang: true,
      });

      walk.simple(ast, {
        NewExpression: (node: acorn.Node) => {
          this.handleNewExpression(node as NewExpressionNode);
        },
      });
    } catch (parseError) {
      // Fallback regex for minified code
      this.fallbackRegexExtract(code);
      this.errors.push({
        message: `AST parse failed: ${parseError instanceof Error ? parseError.message : String(parseError)}`,
      });
    }

    return { configs: this.configs, errors: this.errors };
  }

  /**
   * Handle NewExpression node (new Lenis(...))
   */
  private handleNewExpression(node: NewExpressionNode): void {
    if (node.callee.type !== 'Identifier') return;

    const callee = node.callee as IdentifierNode;
    if (callee.name !== 'Lenis') return;

    const config = this.parseLenisConfig(node);
    if (config) {
      this.configs.push(config);
    }
  }

  /**
   * Parse Lenis constructor call
   */
  private parseLenisConfig(node: NewExpressionNode): LenisConfig | null {
    const configArg = node.arguments[0];
    const options = this.extractObjectValue(configArg);

    return {
      duration: options.duration as number | undefined,
      easing: options.easing as string | undefined,
      orientation: options.orientation as 'vertical' | 'horizontal' | undefined,
      gestureOrientation: options.gestureOrientation as
        | 'vertical'
        | 'horizontal'
        | 'both'
        | undefined,
      smoothWheel: options.smoothWheel as boolean | undefined,
      wheelMultiplier: options.wheelMultiplier as number | undefined,
      touchMultiplier: options.touchMultiplier as number | undefined,
      infinite: options.infinite as boolean | undefined,
      source: this.sourceCode.slice(node.start, node.end),
    };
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

  private getPropertyKey(prop: PropertyNode): string | null {
    if (prop.key.type === 'Identifier') {
      return prop.key.name;
    }
    if (prop.key.type === 'Literal') {
      return String((prop.key as LiteralNode).value);
    }
    return null;
  }

  private extractValue(node: AcornNode): unknown {
    switch (node.type) {
      case 'Literal':
        return (node as LiteralNode).value;
      case 'Identifier':
        return `{{${(node as IdentifierNode).name}}}`;
      default:
        return this.sourceCode.slice(node.start, node.end);
    }
  }

  /**
   * Fallback regex for minified code
   */
  private fallbackRegexExtract(code: string): void {
    const lenisPattern = /new\s+Lenis\s*\(/g;
    let match;

    while ((match = lenisPattern.exec(code)) !== null) {
      // Find the end of the constructor call
      let depth = 1;
      let end = match.index + match[0].length;
      while (depth > 0 && end < code.length) {
        if (code[end] === '(') depth++;
        if (code[end] === ')') depth--;
        end++;
      }

      this.configs.push({
        source: code.slice(match.index, end),
      });
    }
  }
}

/**
 * Convenience function for one-off extraction
 */
export function extractLenisConfigs(code: string): LenisConfig[] {
  const extractor = new LenisExtractor();
  return extractor.extract(code).configs;
}
