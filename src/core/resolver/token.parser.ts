export interface Token {
  type: 'text' | 'variable';
  value: string;
}

export class TokenParser {
  /**
   * High-performance lexical analyzer for placeholders
   * Splits a string into text and variable tokens.
   */
  public parse(input: string): Token[] {
    const tokens: Token[] = [];
    // Matches both {{variable}} and ${variable} styles (including dashes like step-12345)
    const regex = /(?:\{\{([\w.-]+)\}\})|(?:\$\{([\w.-]+)\})/g;
    let lastIndex = 0;
    let match: RegExpExecArray | null;

    while ((match = regex.exec(input)) !== null) {
      if (match.index > lastIndex) {
        tokens.push({
          type: 'text',
          value: input.substring(lastIndex, match.index)
        });
      }
      // If it matched {{variable}}, match[1] has value. If ${variable}, match[2] has value.
      const varVal = match[1] || match[2];
      tokens.push({
        type: 'variable',
        value: varVal
      });
      lastIndex = regex.lastIndex;
    }

    if (lastIndex < input.length) {
      tokens.push({
        type: 'text',
        value: input.substring(lastIndex)
      });
    }

    return tokens;
  }
}
