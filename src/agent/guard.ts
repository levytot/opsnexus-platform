/**
 * @file guard.ts
 * @description Security Interception Engine. Enforces safety checks before MCP execution.
 * @dependencies DomainException, ErrorCode
 */
import { ISopStep } from './state';
import { DomainException, ErrorCode } from '../core/exceptions/domain.exception';
import { logger } from '../infra/logger/pino.logger';

export class GuardEngine {
  private static readonly HIGH_RISK_SYSTEMS = ['kubernetes', 'database', 'iam'];
  private static readonly HIGH_RISK_ACTIONS = ['restart', 'delete', 'scale_down', 'terminate', 'drop', 'revoke', 'force'];

  /**
   * Evaluates if a tool execution requires Human-In-The-Loop (HITL) approval.
   * @param system Target system name
   * @param action Target action/tool name
   * @param params Execution parameters
   * @param overrides Guard overrides from SOP template
   * @returns boolean - true if approval is required
   */
  public static evaluateRisk(
    system: string,
    action: string,
    params: Record<string, unknown>,
    overrides?: { forceApproval?: boolean }
  ): 'LOW' | 'MEDIUM' | 'HIGH' | 'CRITICAL' {
    if (!system || !action || typeof system !== 'string' || typeof action !== 'string') {
      return 'LOW';
    }

    if (overrides?.forceApproval) {
      logger.info({ system, action }, 'Guard override: forceApproval is true');
      return 'HIGH';
    }

    let riskScore = 0;

    if (this.HIGH_RISK_SYSTEMS.includes(system.toLowerCase())) {
      riskScore += 50;
    }

    const actionLower = action.toLowerCase();
    if (this.HIGH_RISK_ACTIONS.some(riskAction => actionLower.includes(riskAction))) {
      riskScore += 50;
    }

    // Check for dangerous parameters
    const paramString = JSON.stringify(params).toLowerCase();
    if (paramString.includes('force=true') || paramString.includes('cascade=true') || paramString.includes('all_namespaces=true')) {
      riskScore += 100; // Critical
    }

    logger.debug({ system, action, riskScore }, 'Guard evaluated risk score');

    if (riskScore >= 100) return 'CRITICAL';
    if (riskScore >= 75) return 'HIGH';
    if (riskScore >= 50) return 'MEDIUM';
    return 'LOW';
  }

  public static requiresApproval(
    system: string,
    action: string,
    params: Record<string, unknown>,
    overrides?: { forceApproval?: boolean }
  ): boolean {
    return this.evaluateRisk(system, action, params, overrides) !== 'LOW';
  }
}
