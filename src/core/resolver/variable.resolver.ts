/**
 * @file variable.resolver.ts
 * @description Dynamic variable resolution engine using a path-based approach (e.g. {{steps.s0.output}}).
 * @dependencies TokenParser, structuredClone
 */
import { TokenParser, Token } from './token.parser';

export class DynamicVariableResolver {
  private parser: TokenParser;

  constructor() {
    this.parser = new TokenParser();
  }

  /**
   * Resolves a template string containing variables like {{foo.bar}}
   * against a provided context map. Deep clones objects to avoid mutation.
   */
  public resolveString(template: string, contextMap: Record<string, unknown>): string {
    const tokens = this.parser.parse(template);
    return tokens.map(token => {
      if (token.type === 'variable') {
        const val = this.getValueFromPath(contextMap, token.value);
        if (val === undefined) {
          return `{{${token.value}}}`;
        }
        if (typeof val === 'object' && val !== null) {
          return JSON.stringify(val);
        }
        return String(val);
      }
      return token.value;
    }).join('');
  }

  /**
   * Recursively resolves values within a parameters object.
   */
  public resolveObject(params: Record<string, unknown>, contextMap: Record<string, unknown>): Record<string, unknown> {
    const resolved = structuredClone(params);
    this.deepResolve(resolved, contextMap);
    return resolved;
  }

  private deepResolve(obj: Record<string, unknown> | Array<unknown>, contextMap: Record<string, unknown>): void {
    if (Array.isArray(obj)) {
      for (let i = 0; i < obj.length; i++) {
        if (typeof obj[i] === 'string') {
          obj[i] = this.resolveString(obj[i] as string, contextMap);
        } else if (typeof obj[i] === 'object' && obj[i] !== null) {
          this.deepResolve(obj[i] as Record<string, unknown> | Array<unknown>, contextMap);
        }
      }
    } else {
      for (const [key, value] of Object.entries(obj)) {
        if (typeof value === 'string') {
          obj[key] = this.resolveString(value, contextMap);
        } else if (typeof value === 'object' && value !== null) {
          this.deepResolve(value as Record<string, unknown> | Array<unknown>, contextMap);
        }
      }
    }
  }

  private getValueFromPath(obj: Record<string, unknown>, path: string): unknown {
    const keys = path.split('.');
    let current: unknown = obj;
    for (const key of keys) {
      if (current && typeof current === 'object' && key in current) {
        current = (current as Record<string, unknown>)[key];
      } else {
        return undefined;
      }
    }
    return current;
  }
}

export const resolver = new DynamicVariableResolver();
