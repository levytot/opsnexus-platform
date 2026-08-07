# OpsNexus Platform (Backend)

The enterprise AI Agent platform backend.

## Overview

OpsNexus Platform is the backend server that drives the intelligent IT operations workflows. It utilizes advanced AI capabilities (via LLMs and Vector Databases) and integrates with internal IT systems (such as JIRA) via the Model Context Protocol (MCP). It handles task orchestration, execution traces, agent profiles, and serves the frontend dashboard API.

## Tech Stack

- **Runtime:** Node.js, TypeScript
- **Framework:** Fastify
- **AI/LLM:** LangChain, OpenAI
- **Agent Framework:** LangGraph
- **Database:** PostgreSQL (with `pg` driver)
- **Protocol:** MCP (Model Context Protocol)

## Setup & Run

### Prerequisites

- Node.js (v18+ recommended)
- PostgreSQL

### Installation

```bash
cd code/opsnexus-platform
npm install
```

### Environment Configuration

Create a `.env` file in the root of the project with the necessary variables (e.g., Database connection, OpenAI keys, etc.).

### Scripts

- **Development:** `npm run dev` - Runs the application in development mode with `ts-node`.
- **Build:** `npm run build` - Compiles the TypeScript code.
- **Start:** `npm start` - Runs the compiled output.
- **Test:** `npm test` - Runs tests via Jest.

## Project Structure

- `src/api` - Fastify REST routes, SSE streams, and middleware.
- `src/agent` - LangGraph definitions, deterministic planners, and React agents.
- `src/core` - Domain logic, exceptions, and core services.
- `src/infra` - Infrastructure layers (DB repositories, LLM factory, observability).
- `src/mcp` - Model Context Protocol clients and integration.
- `migrations` - Database schema migrations (SQL).
- `configs` - Configuration files like skills registries.

## Architecture Highlights

This backend is designed with an agentic architecture (LangGraph) allowing complex, stateful task execution. It uses MCP for standardized tool/system integration.
