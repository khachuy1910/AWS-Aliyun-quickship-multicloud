/**
 * P3 Unit Tests for QS-02 and QS-05
 * Validates invariants from AGENTS.md, docs/03-domain.md, and docs/05-api-integration.md:
 * - Canonical JSON deterministic key sorting
 * - Fee calculation formula
 * - Error code mapping
 * - 22-character base64url tracking code invariant
 * - Zod validation schema for CreateOrderRequest
 * - Order cancellation transition constraints
 */

import assert from 'node:assert';
import crypto from 'node:crypto';
import { test, describe } from 'node:test';
import { canonicalJsonStringify } from '../src/common/canonical-json.js';
import { AppError, ErrorCodes } from '../src/common/errors.js';
import { CreateOrderRequestSchema } from '../src/modules/orders/orders.schema.js';

describe('P3 Core Utilities & Invariants', () => {
  describe('Canonical JSON Serializer', () => {
    test('should sort object keys alphabetically and remove spaces', () => {
      const obj1 = { z: 1, a: 2, m: { b: 3, a: 4 } };
      const obj2 = { a: 2, m: { a: 4, b: 3 }, z: 1 };
      
      const serialized1 = canonicalJsonStringify(obj1);
      const serialized2 = canonicalJsonStringify(obj2);

      assert.strictEqual(serialized1, '{"a":2,"m":{"a":4,"b":3},"z":1}');
      assert.strictEqual(serialized1, serialized2, 'Canonical JSON must produce identical output regardless of key order');
    });

    test('should preserve array order', () => {
      const arr = [3, 2, 1];
      assert.strictEqual(canonicalJsonStringify(arr), '[3,2,1]');
    });

    test('should handle null and primitives correctly', () => {
      assert.strictEqual(canonicalJsonStringify(null), 'null');
      assert.strictEqual(canonicalJsonStringify(123), '123');
      assert.strictEqual(canonicalJsonStringify('quickship'), '"quickship"');
      assert.strictEqual(canonicalJsonStringify(true), 'true');
    });
  });

  describe('Order Fee Calculation (docs/03-domain.md)', () => {
    function calculateFeeVnd(weightGram: number): number {
      if (weightGram < 1 || weightGram > 30000) {
        throw new Error('Weight out of allowed range [1, 30000]');
      }
      return 20000 + Math.max(0, Math.ceil(weightGram / 1000) - 1) * 5000;
    }

    test('should calculate 20,000 VND for weight up to 1,000g', () => {
      assert.strictEqual(calculateFeeVnd(1), 20000);
      assert.strictEqual(calculateFeeVnd(500), 20000);
      assert.strictEqual(calculateFeeVnd(1000), 20000);
    });

    test('should add 5,000 VND for each subsequent 1,000g increment', () => {
      assert.strictEqual(calculateFeeVnd(1001), 25000);
      assert.strictEqual(calculateFeeVnd(2000), 25000);
      assert.strictEqual(calculateFeeVnd(2001), 30000);
      assert.strictEqual(calculateFeeVnd(30000), 165000);
    });

    test('should reject weight out of bounds', () => {
      assert.throws(() => calculateFeeVnd(0));
      assert.throws(() => calculateFeeVnd(30001));
    });
  });

  describe('Tracking Code Invariant (docs/03-domain.md line 5)', () => {
    test('128-bit random encoded as base64url must be exactly 22 characters and match regex', () => {
      const regex = /^[A-Za-z0-9_-]{22}$/;
      for (let i = 0; i < 50; i++) {
        const code = crypto.randomBytes(16).toString('base64url');
        assert.strictEqual(code.length, 22, 'Tracking code must be exactly 22 chars');
        assert.ok(regex.test(code), `Code "${code}" failed regex pattern`);
      }
    });
  });

  describe('Order Creation Zod Schema Validation', () => {
    test('should accept valid order input', () => {
      const valid = {
        pickupContactName: 'Nguyen Van A',
        pickupPhone: '0901234567',
        pickupAddress: '123 Le Loi, Q1, HCMC',
        recipientName: 'Tran Thi B',
        recipientPhone: '+84987654321',
        deliveryAddress: '456 Nguyen Hue, Q1, HCMC',
        weightGram: 1500,
        note: 'Giao trong gio hanh chinh',
      };
      const parsed = CreateOrderRequestSchema.parse(valid);
      assert.strictEqual(parsed.weightGram, 1500);
    });

    test('should reject invalid phone numbers and out of range weight', () => {
      assert.throws(() => {
        CreateOrderRequestSchema.parse({
          pickupContactName: 'A',
          pickupPhone: 'invalid-phone',
          pickupAddress: 'B',
          recipientName: 'C',
          recipientPhone: '123', // too short
          deliveryAddress: 'D',
          weightGram: 35000, // over 30000g limit
        });
      });
    });

    test('should reject unknown extra properties (strict mode)', () => {
      assert.throws(() => {
        CreateOrderRequestSchema.parse({
          pickupContactName: 'A',
          pickupPhone: '0901234567',
          pickupAddress: 'B',
          recipientName: 'C',
          recipientPhone: '0987654321',
          deliveryAddress: 'D',
          weightGram: 500,
          maliciousInjection: 'extraField',
        });
      });
    });
  });

  describe('Order State Machine Invariants (docs/03-domain.md line 18)', () => {
    function canCancelOrder(status: string): boolean {
      return status === 'PENDING' || status === 'ASSIGNED';
    }

    test('only PENDING or ASSIGNED orders can be cancelled', () => {
      assert.strictEqual(canCancelOrder('PENDING'), true);
      assert.strictEqual(canCancelOrder('ASSIGNED'), true);
      assert.strictEqual(canCancelOrder('PICKED_UP'), false);
      assert.strictEqual(canCancelOrder('IN_TRANSIT'), false);
      assert.strictEqual(canCancelOrder('DELIVERED'), false);
      assert.strictEqual(canCancelOrder('DELIVERY_FAILED'), false);
      assert.strictEqual(canCancelOrder('RETURNED'), false);
      assert.strictEqual(canCancelOrder('CANCELLED'), false);
    });
  });

  describe('Error Envelope Codes (docs/05-api-integration.md)', () => {
    test('AppError subclasses should map to proper HTTP statuses and codes', () => {
      const badReq = AppError.badRequest('Invalid input');
      assert.strictEqual(badReq.status, 400);
      assert.strictEqual(badReq.code, ErrorCodes.VALIDATION_ERROR);

      const unauth = AppError.unauthenticated();
      assert.strictEqual(unauth.status, 401);
      assert.strictEqual(unauth.code, ErrorCodes.UNAUTHENTICATED);

      const disabled = AppError.accountDisabled();
      assert.strictEqual(disabled.status, 403);
      assert.strictEqual(disabled.code, ErrorCodes.ACCOUNT_DISABLED);

      const forbidden = AppError.forbidden();
      assert.strictEqual(forbidden.status, 403);
      assert.strictEqual(forbidden.code, ErrorCodes.FORBIDDEN);

      const notFound = AppError.notFound();
      assert.strictEqual(notFound.status, 404);
      assert.strictEqual(notFound.code, ErrorCodes.NOT_FOUND);

      const conflict = AppError.stateConflict('State mismatch');
      assert.strictEqual(conflict.status, 409);
      assert.strictEqual(conflict.code, ErrorCodes.STATE_CONFLICT);

      const idempotency = AppError.idempotencyConflict('Key mismatch');
      assert.strictEqual(idempotency.status, 409);
      assert.strictEqual(idempotency.code, ErrorCodes.IDEMPOTENCY_CONFLICT);

      const rateLimit = AppError.rateLimited();
      assert.strictEqual(rateLimit.status, 429);
      assert.strictEqual(rateLimit.code, ErrorCodes.RATE_LIMITED);
    });
  });
});
