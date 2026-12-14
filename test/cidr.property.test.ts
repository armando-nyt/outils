import fc from "fast-check";
import { describe, expect, test } from "vitest";
import {
  calculateCidr,
  formatIpv4,
  isAddressInSubnet,
  MAX_IPV4,
  parseIpv4,
} from "../src/cidr/index.js";

const ipv4IntArb = fc.integer({ min: 0, max: MAX_IPV4 });
const prefixArb = fc.integer({ min: 0, max: 32 });

describe("IPv4 CIDR mathematical invariants", () => {
  test("converting an IPv4 integer to dotted-decimal and back preserves the address", () => {
    fc.assert(
      fc.property(ipv4IntArb, (ipInt) => {
        const formatted = formatIpv4(ipInt);
        const parsed = parseIpv4(formatted);
        expect(parsed).toEqual({ ok: true, value: ipInt });
      }),
    );
  });

  test("an IP address always belongs to the network derived from that address and prefix", () => {
    fc.assert(
      fc.property(ipv4IntArb, prefixArb, (ipInt, prefix) => {
        const result = calculateCidr(ipInt, prefix);
        expect(isAddressInSubnet(ipInt, result.networkInt, prefix)).toBe(true);
      }),
    );
  });

  test("applying the same prefix calculation to the derived network is idempotent", () => {
    fc.assert(
      fc.property(ipv4IntArb, prefixArb, (ipInt, prefix) => {
        const first = calculateCidr(ipInt, prefix);
        const second = calculateCidr(first.networkInt, prefix);

        expect(second.networkInt).toBe(first.networkInt);
        expect(second.subnetMaskInt).toBe(first.subnetMaskInt);
        expect(second.wildcardMaskInt).toBe(first.wildcardMaskInt);
        expect(second.broadcastInt).toBe(first.broadcastInt);
        expect(second.firstUsableInt).toBe(first.firstUsableInt);
        expect(second.lastUsableInt).toBe(first.lastUsableInt);
      }),
    );
  });

  test("total addresses always equals 2^(32 - prefix) and masks complement to MAX_IPV4", () => {
    fc.assert(
      fc.property(ipv4IntArb, prefixArb, (ipInt, prefix) => {
        const result = calculateCidr(ipInt, prefix);

        expect(result.totalAddresses).toBe(2 ** (32 - prefix));
        expect(result.subnetMaskInt + result.wildcardMaskInt).toBe(MAX_IPV4);
        expect(result.networkBitCount + result.hostBitCount).toBe(32);
      }),
    );
  });

  test("a more restrictive subnet is always contained within its parent network", () => {
    fc.assert(
      fc.property(ipv4IntArb, prefixArb, prefixArb, (ipInt, pA, pB) => {
        const parentPrefix = Math.min(pA, pB);
        const childPrefix = Math.max(pA, pB);

        const parent = calculateCidr(ipInt, parentPrefix);
        const child = calculateCidr(ipInt, childPrefix);

        const parentEnd = parent.networkInt + parent.totalAddresses - 1;
        const childEnd = child.networkInt + child.totalAddresses - 1;

        expect(child.networkInt).toBeGreaterThanOrEqual(parent.networkInt);
        expect(childEnd).toBeLessThanOrEqual(parentEnd);
        expect(isAddressInSubnet(child.networkInt, parent.networkInt, parentPrefix)).toBe(true);
        expect(isAddressInSubnet(childEnd, parent.networkInt, parentPrefix)).toBe(true);
      }),
    );
  });

  test("network ranges stay within IPv4 space, align to boundaries, and order first <= last", () => {
    fc.assert(
      fc.property(ipv4IntArb, prefixArb, (ipInt, prefix) => {
        const result = calculateCidr(ipInt, prefix);

        // Alignment to subnet block size
        expect(result.networkInt % result.totalAddresses).toBe(0);

        // Bounds within [0, MAX_IPV4]
        expect(result.networkInt).toBeGreaterThanOrEqual(0);
        expect(result.networkInt + result.totalAddresses - 1).toBeLessThanOrEqual(MAX_IPV4);
        expect(result.firstUsableInt).toBeGreaterThanOrEqual(0);
        expect(result.lastUsableInt).toBeLessThanOrEqual(MAX_IPV4);

        // Ordering
        expect(result.firstUsableInt).toBeLessThanOrEqual(result.lastUsableInt);

        if (prefix <= 30) {
          expect(result.broadcastInt).not.toBeNull();
          expect(result.networkInt).toBeLessThan(result.firstUsableInt);
          expect(result.lastUsableInt).toBeLessThan(result.broadcastInt as number);
          expect(result.usableHostAddresses).toBe(result.totalAddresses - 2);
        } else {
          expect(result.broadcastInt).toBeNull();
          expect(result.usableHostAddresses).toBe(result.totalAddresses);
        }
      }),
    );
  });

  test("binary representation is 32 bits and round-trips to the input integer", () => {
    fc.assert(
      fc.property(ipv4IntArb, prefixArb, (ipInt, prefix) => {
        const result = calculateCidr(ipInt, prefix);

        expect(result.binaryAddress).toMatch(/^[01]{32}$/);
        expect(result.binaryOctets.join("")).toBe(result.binaryAddress);
        expect(Number.parseInt(result.binaryAddress, 2)).toBe(ipInt);
      }),
    );
  });
});
