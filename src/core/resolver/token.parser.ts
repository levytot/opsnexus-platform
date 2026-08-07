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
    const regex = /\{\{([\w.]+)\}\}/g;
    let lastIndex = 0;
    let match: RegExpExecArray | null;

    while ((match = regex.exec(input)) !== null) {
      if (match.index > lastIndex) {
        tokens.push({
          type: 'text',
          value: input.substring(lastIndex, match.index)
        });
      }
      tokens.push({
        type: 'variable',
        value: match[1]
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
