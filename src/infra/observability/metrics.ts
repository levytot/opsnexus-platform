import client from 'prom-client';

// Prometheus Metrics Registry
const registry = new client.Registry();

// Default metrics (CPU, Memory, Event Loop)
client.collectDefaultMetrics({ register: registry, prefix: 'opsnexus_' });

export const metrics = {
  mcpCallsTotal: new client.Counter({
    name: 'opsnexus_mcp_calls_total',
    help: 'Total number of MCP tool calls',
    labelNames: ['system', 'tool', 'status'],
    registers: [registry]
  }),
  mcpCallDuration: new client.Histogram({
    name: 'opsnexus_mcp_call_duration_seconds',
    help: 'Duration of MCP tool calls in seconds',
    labelNames: ['system', 'tool'],
    registers: [registry]
  }),
  classifierModeTotal: new client.Counter({
    name: 'opsnexus_classifier_mode_total',
    help: 'Total classifications by mode',
    labelNames: ['mode'],
    registers: [registry]
  }),
  classifierConfidence: new client.Histogram({
    name: 'opsnexus_classifier_confidence',
    help: 'Confidence score distribution',
    labelNames: ['mode'],
    registers: [registry]
  })
};

export function getMetricsRegistry() {
  return registry;
}
