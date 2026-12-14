import { describe, expect, test } from "vitest";
import {
  calculateCidr,
  formatIpv4,
  ipv4ToOctets,
  isAddressInSubnet,
  MAX_IPV4,
  parseCidr,
  parseIpv4,
  parsePrefix,
} from "../src/cidr/index.js";

function mustParseIp(input: string): number {
  const result = parseIpv4(input);
  if (!result.ok) throw new Error(`Unexpected parse failure for ${input}: ${result.error}`);
  return result.value;
}

describe("parseIpv4", () => {
  test("parses valid IPv4 addresses including boundaries", () => {
    expect(parseIpv4("0.0.0.0")).toEqual({ ok: true, value: 0 });
    expect(parseIpv4("192.168.1.10")).toEqual({ ok: true, value: 3_232_235_786 });
    expect(parseIpv4("255.255.255.255")).toEqual({ ok: true, value: MAX_IPV4 });
    expect(parseIpv4("  10.0.0.1  ")).toEqual({ ok: true, value: 167_772_161 });
  });

  test("rejects malformed addresses, leading zeros, and out-of-range octets", () => {
    const invalidInputs = [
      "",
      "   ",
      "192.168.1",
      "192.168.1.1.1",
      "192.168..1",
      ".192.168.1.1",
      "192.168.1.",
      "256.0.0.1",
      "10.0.0.999",
      "-1.0.0.0",
      "10.0.0.-1",
      "01.2.3.4",
      "10.00.0.1",
      "192.168.1.1a",
      "192. 168.1.1",
      "0x10.0.0.1",
      "192.168.1.1/24",
    ];

    for (const input of invalidInputs) {
      const result = parseIpv4(input);
      expect(result.ok, `Expected "${input}" to be invalid`).toBe(false);
    }
  });
});

describe("parsePrefix", () => {
  test("parses valid prefixes with or without leading slash", () => {
    expect(parsePrefix("0")).toEqual({ ok: true, value: 0 });
    expect(parsePrefix("/0")).toEqual({ ok: true, value: 0 });
    expect(parsePrefix("24")).toEqual({ ok: true, value: 24 });
    expect(parsePrefix("/32")).toEqual({ ok: true, value: 32 });
    expect(parsePrefix(16)).toEqual({ ok: true, value: 16 });
    const negZero = parsePrefix(-0);
    expect(negZero.ok).toBe(true);
    if (negZero.ok) {
      expect(Object.is(negZero.value, 0)).toBe(true);
    }
  });

  test("rejects invalid prefix lengths", () => {
    const invalidInputs: Array<string | number> = [
      "",
      "/",
      "-1",
      "33",
      "/33",
      "08",
      "00",
      "24.5",
      "abc",
      -1,
      33,
      24.5,
      Number.NaN,
    ];

    for (const input of invalidInputs) {
      const result = parsePrefix(input);
      expect(result.ok, `Expected "${String(input)}" to be invalid`).toBe(false);
    }
  });
});

describe("parseCidr", () => {
  test("parses valid CIDR notation including whitespace around slash", () => {
    expect(parseCidr("192.168.1.42/24")).toEqual({
      ok: true,
      value: { ip: 3_232_235_818, prefix: 24 },
    });
    expect(parseCidr("192.168.1.42 / 24")).toEqual({
      ok: true,
      value: { ip: 3_232_235_818, prefix: 24 },
    });
  });

  test("rejects missing or duplicate slashes and invalid parts", () => {
    expect(parseCidr("192.168.1.42").ok).toBe(false);
    expect(parseCidr("/24").ok).toBe(false);
    expect(parseCidr("192.168.1.42/").ok).toBe(false);
    expect(parseCidr("192.168.1.42/24/1").ok).toBe(false);
    expect(parseCidr("192.168.1.42/33").ok).toBe(false);
    expect(parseCidr("999.168.1.42/24").ok).toBe(false);
  });
});

describe("formatIpv4 and ipv4ToOctets", () => {
  test("formats boundary integers accurately", () => {
    expect(formatIpv4(0)).toBe("0.0.0.0");
    expect(formatIpv4(MAX_IPV4)).toBe("255.255.255.255");
    expect(ipv4ToOctets(mustParseIp("172.16.254.1"))).toEqual([172, 16, 254, 1]);
  });

  test("throws RangeError for out-of-range integers", () => {
    expect(() => formatIpv4(-1)).toThrow(RangeError);
    expect(() => formatIpv4(MAX_IPV4 + 1)).toThrow(RangeError);
    expect(() => formatIpv4(1.5)).toThrow(RangeError);
  });
});

describe("calculateCidr", () => {
  test("/0 default route spans the entire IPv4 address space", () => {
    const result = calculateCidr(mustParseIp("192.168.1.1"), 0);

    expect(result.kind).toBe("standard");
    expect(result.cidrNotation).toBe("0.0.0.0/0");
    expect(result.networkAddress).toBe("0.0.0.0");
    expect(result.subnetMask).toBe("0.0.0.0");
    expect(result.wildcardMask).toBe("255.255.255.255");
    expect(result.broadcastAddress).toBe("255.255.255.255");
    expect(result.firstUsableAddress).toBe("0.0.0.1");
    expect(result.lastUsableAddress).toBe("255.255.255.254");
    expect(result.totalAddresses).toBe(4_294_967_296);
    expect(result.usableHostAddresses).toBe(4_294_967_294);
    expect(result.networkBitCount).toBe(0);
    expect(result.hostBitCount).toBe(32);
  });

  test("/8 classful private block", () => {
    const result = calculateCidr(mustParseIp("10.42.99.5"), 8);

    expect(result.networkAddress).toBe("10.0.0.0");
    expect(result.subnetMask).toBe("255.0.0.0");
    expect(result.wildcardMask).toBe("0.255.255.255");
    expect(result.broadcastAddress).toBe("10.255.255.255");
    expect(result.firstUsableAddress).toBe("10.0.0.1");
    expect(result.lastUsableAddress).toBe("10.255.255.254");
    expect(result.totalAddresses).toBe(16_777_216);
    expect(result.usableHostAddresses).toBe(16_777_214);
  });

  test("/16 network", () => {
    const result = calculateCidr(mustParseIp("172.16.45.200"), 16);

    expect(result.networkAddress).toBe("172.16.0.0");
    expect(result.subnetMask).toBe("255.255.0.0");
    expect(result.wildcardMask).toBe("0.0.255.255");
    expect(result.broadcastAddress).toBe("172.16.255.255");
    expect(result.firstUsableAddress).toBe("172.16.0.1");
    expect(result.lastUsableAddress).toBe("172.16.255.254");
    expect(result.totalAddresses).toBe(65_536);
    expect(result.usableHostAddresses).toBe(65_534);
  });

  test("/22 supernet spanning multiple /24 blocks", () => {
    const result = calculateCidr(mustParseIp("192.168.5.77"), 22);

    expect(result.networkAddress).toBe("192.168.4.0");
    expect(result.subnetMask).toBe("255.255.252.0");
    expect(result.wildcardMask).toBe("0.0.3.255");
    expect(result.broadcastAddress).toBe("192.168.7.255");
    expect(result.firstUsableAddress).toBe("192.168.4.1");
    expect(result.lastUsableAddress).toBe("192.168.7.254");
    expect(result.totalAddresses).toBe(1024);
    expect(result.usableHostAddresses).toBe(1022);
  });

  test("/24 standard subnet and binary representation", () => {
    const result = calculateCidr(mustParseIp("192.168.1.10"), 24);

    expect(result.networkAddress).toBe("192.168.1.0");
    expect(result.subnetMask).toBe("255.255.255.0");
    expect(result.wildcardMask).toBe("0.0.0.255");
    expect(result.broadcastAddress).toBe("192.168.1.255");
    expect(result.firstUsableAddress).toBe("192.168.1.1");
    expect(result.lastUsableAddress).toBe("192.168.1.254");
    expect(result.totalAddresses).toBe(256);
    expect(result.usableHostAddresses).toBe(254);
    expect(result.binaryOctets).toEqual(["11000000", "10101000", "00000001", "00001010"]);
    expect(result.binaryAddress).toBe("11000000101010000000000100001010");
  });

  test("/30 small transit subnet", () => {
    const result = calculateCidr(mustParseIp("10.0.0.6"), 30);

    expect(result.kind).toBe("standard");
    expect(result.networkAddress).toBe("10.0.0.4");
    expect(result.subnetMask).toBe("255.255.255.252");
    expect(result.wildcardMask).toBe("0.0.0.3");
    expect(result.broadcastAddress).toBe("10.0.0.7");
    expect(result.firstUsableAddress).toBe("10.0.0.5");
    expect(result.lastUsableAddress).toBe("10.0.0.6");
    expect(result.totalAddresses).toBe(4);
    expect(result.usableHostAddresses).toBe(2);
  });

  test("/31 point-to-point link (RFC 3021)", () => {
    const result = calculateCidr(mustParseIp("10.0.0.1"), 31);

    expect(result.kind).toBe("point-to-point");
    expect(result.networkAddress).toBe("10.0.0.0");
    expect(result.subnetMask).toBe("255.255.255.254");
    expect(result.wildcardMask).toBe("0.0.0.1");
    expect(result.broadcastAddress).toBeNull();
    expect(result.broadcastInt).toBeNull();
    expect(result.firstUsableAddress).toBe("10.0.0.0");
    expect(result.lastUsableAddress).toBe("10.0.0.1");
    expect(result.totalAddresses).toBe(2);
    expect(result.usableHostAddresses).toBe(2);
  });

  test("/32 single host route", () => {
    const result = calculateCidr(mustParseIp("203.0.113.42"), 32);

    expect(result.kind).toBe("host");
    expect(result.networkAddress).toBe("203.0.113.42");
    expect(result.subnetMask).toBe("255.255.255.255");
    expect(result.wildcardMask).toBe("0.0.0.0");
    expect(result.broadcastAddress).toBeNull();
    expect(result.broadcastInt).toBeNull();
    expect(result.firstUsableAddress).toBe("203.0.113.42");
    expect(result.lastUsableAddress).toBe("203.0.113.42");
    expect(result.totalAddresses).toBe(1);
    expect(result.usableHostAddresses).toBe(1);
  });

  test("throws RangeError for out-of-range inputs", () => {
    expect(() => calculateCidr(-1, 24)).toThrow(RangeError);
    expect(() => calculateCidr(MAX_IPV4 + 1, 24)).toThrow(RangeError);
    expect(() => calculateCidr(0, -1)).toThrow(RangeError);
    expect(() => calculateCidr(0, 33)).toThrow(RangeError);
  });

  test("isAddressInSubnet checks membership accurately including unaligned networks and boundaries", () => {
    const net = mustParseIp("192.168.1.0");
    expect(isAddressInSubnet(mustParseIp("192.168.1.0"), net, 24)).toBe(true);
    expect(isAddressInSubnet(mustParseIp("192.168.1.255"), net, 24)).toBe(true);
    expect(isAddressInSubnet(mustParseIp("192.168.2.0"), net, 24)).toBe(false);
    expect(isAddressInSubnet(mustParseIp("192.168.0.255"), net, 24)).toBe(false);

    // Unaligned networkInt is normalized to its subnet boundary
    const unaligned = mustParseIp("192.168.1.10");
    expect(isAddressInSubnet(mustParseIp("192.168.1.1"), unaligned, 24)).toBe(true);
    expect(isAddressInSubnet(mustParseIp("192.168.2.5"), unaligned, 24)).toBe(false);

    // /0, /31, /32 boundaries
    expect(isAddressInSubnet(mustParseIp("255.255.255.255"), mustParseIp("10.0.0.1"), 0)).toBe(
      true,
    );
    expect(isAddressInSubnet(mustParseIp("10.0.0.0"), mustParseIp("10.0.0.1"), 31)).toBe(true);
    expect(isAddressInSubnet(mustParseIp("10.0.0.2"), mustParseIp("10.0.0.1"), 31)).toBe(false);
    expect(isAddressInSubnet(mustParseIp("10.0.0.1"), mustParseIp("10.0.0.1"), 32)).toBe(true);
    expect(isAddressInSubnet(mustParseIp("10.0.0.2"), mustParseIp("10.0.0.1"), 32)).toBe(false);
  });
});
