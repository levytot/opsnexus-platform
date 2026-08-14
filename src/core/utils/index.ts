import * as fs from 'fs';
import * as path from 'path';
import * as yaml from 'js-yaml';

/**
 * Safely parses potential JSON string with fallback to raw string/content.
 */
export function safeParseJson(content: unknown): any {
  if (typeof content !== 'string') {
    return content;
  }
  const text = content.trim();
  try {
    // Strip markdown code blocks if present
    const cleanText = text.replace(/^```json\s*|```$/g, '').trim();
    return JSON.parse(cleanText);
  } catch {
    // Attempt standard regex match for first outer object/array as fallback
    const jsonMatch = text.match(/\{[\s\S]*\}|\[[\s\S]*\]/);
    if (jsonMatch) {
      try {
        return JSON.parse(jsonMatch[0]);
      } catch {
        // Fallback
      }
    }
  }
  return text;
}

/**
 * Loads a YAML prompt configuration file from config directory and replaces placeholders.
 * 
 * @param configFileName Name of the yaml file (e.g., 'classification-prompt.yaml')
 * @param replacements Key-value pairs of string placeholders to replace in the prompt
 * @returns Fully loaded and resolved prompt string
 */
export function loadYamlPrompt(configFileName: string, replacements?: Record<string, string>): string {
  const yamlPath = path.resolve(process.cwd(), 'config', configFileName);
  const fileContents = fs.readFileSync(yamlPath, 'utf8');
  const config = yaml.load(fileContents) as { prompt: string };
  
  if (!config || !config.prompt) {
    throw new Error(`Prompt content not found in YAML config: ${configFileName}`);
  }
  
  let prompt = config.prompt;
  if (replacements) {
    for (const [placeholder, value] of Object.entries(replacements)) {
      // Replaces all occurrences of ${placeholder} or {{placeholder}}
      prompt = prompt.split(`\${${placeholder}}`).join(value);
      prompt = prompt.split(`{{${placeholder}}}`).join(value);
    }
  }
  return prompt;
}

/**
 * Safely extracts a single tenantId string from query parameter which could be a string or string array.
 */
export function getSingleTenantId(tenantIdQuery: any, defaultVal = 'default'): string {
  if (!tenantIdQuery) return defaultVal;
  if (Array.isArray(tenantIdQuery)) {
    // Return the last non-empty element or fallback
    for (let i = tenantIdQuery.length - 1; i >= 0; i--) {
      const val = tenantIdQuery[i];
      if (val && typeof val === 'string' && val.trim() !== 'BACKGROUND' && val.trim() !== '') {
        return val.trim();
      }
    }
    // If all are BACKGROUND or empty, return the last element
    const last = tenantIdQuery[tenantIdQuery.length - 1];
    return typeof last === 'string' ? last.trim() : defaultVal;
  }
  return typeof tenantIdQuery === 'string' ? tenantIdQuery.trim() : defaultVal;
}
