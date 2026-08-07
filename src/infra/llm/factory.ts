/**
 * @file factory.ts
 * @description Central factory for initializing and accessing LLM providers. Adapts to LangChain.js format.
 * @dependencies openai.client.ts, infra/config/loader, pino.logger
 */
import { ChatOpenAI } from '@langchain/openai';
import { loadEnv } from '../config/loader';
import { logger } from '../logger/pino.logger';
import fetchNode from 'node-fetch';
import { HttpsProxyAgent } from 'https-proxy-agent';

export class LlmProviderFactory {
  private static instance: ChatOpenAI | null = null;

  public static create(): ChatOpenAI {
    if (this.instance) {
      return this.instance;
    }

    const env = loadEnv();
    
    // Fallback to older node-fetch + https-proxy-agent approach which successfully authenticated
    let proxyAgent: any;
    if (env.HTTP_PROXY) {
      proxyAgent = new HttpsProxyAgent(env.HTTP_PROXY);
      logger.info({ proxy: env.HTTP_PROXY }, 'Proxy configured (using node-fetch + https-proxy-agent)');
    }

    // Enable LangSmith tracing automatically if set in environment (common for debugging LangGraph)
    const enableTracing = process.env.LANGCHAIN_TRACING_V2 === 'true';

    this.instance = new ChatOpenAI({
      model: env.OPENAI_MODEL,
      temperature: 0.1,
      apiKey: env.OPENAI_API_KEY,
      configuration: {
        baseURL: env.OPENAI_BASE_URL,
        fetch: async (url: any, init: any) => {
          // Force authorization header override inside the fetch implementation
          const headers = new Headers(init?.headers);
          headers.set('Authorization', `Bearer ${env.OPENAI_API_KEY}`);
          
          return fetchNode(url as string, {
            ...init,
            agent: proxyAgent,
            headers: Object.fromEntries(headers.entries())
          } as any) as any;
        }
      } as any
    });

    logger.info({ model: env.OPENAI_MODEL, baseURL: env.OPENAI_BASE_URL }, 'Initialized LangChain ChatOpenAI instance');
    
    return this.instance;
  }
}
