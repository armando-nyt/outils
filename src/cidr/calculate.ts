import { assertValidIpv4Int, assertValidPrefix, formatIpv4, IPV4_SPACE_SIZE } from "./parse.js";

export type CidrKind = "standard" | "point-to-point" | "host";

export type CidrCalculation = {
  inputAddress: string;
  inputInt: number;
  prefix: number;
  cidrNotation: string;
  kind: CidrKind;
  networkAddress: string;
  networkInt: number;
  subnetMask: string;
  subnetMaskInt: number;
  wildcardMask: string;
  wildcardMaskInt: number;
  broadcastAddress: string | null;
  broadcastInt: number | null;
  firstUsableAddress: string;
  firstUsableInt: number;
  lastUsableAddress: string;
  lastUsableInt: number;
  totalAddresses: number;
  usableHostAddresses: number;
  binaryAddress: string;
  binaryOctets: [string, string, string, string];
  networkBitCount: number;
  hostBitCount: number;
};

export function calculateCidr(ipInt: number, prefix: number): CidrCalculation {
  assertValidIpv4Int(ipInt);
  assertValidPrefix(prefix);

  const hostBitCount = 32 - prefix;
  const totalAddresses = 2 ** hostBitCount;
  const wildcardMaskInt = totalAddresses - 1;
  const subnetMaskInt = IPV4_SPACE_SIZE - totalAddresses;
  const networkInt = Math.floor(ipInt / totalAddresses) * totalAddresses;
  const rangeEndInt = networkInt + wildcardMaskInt;

  let kind: CidrKind;
  let broadcastInt: number | null;
  let firstUsableInt: number;
  let lastUsableInt: number;
  let usableHostAddresses: number;

  if (prefix === 32) {
    kind = "host";
    broadcastInt = null;
    firstUsableInt = networkInt;
    lastUsableInt = networkInt;
    usableHostAddresses = 1;
  } else if (prefix === 31) {
    kind = "point-to-point";
    broadcastInt = null;
    firstUsableInt = networkInt;
    lastUsableInt = rangeEndInt;
    usableHostAddresses = 2;
  } else {
    kind = "standard";
    broadcastInt = rangeEndInt;
    firstUsableInt = networkInt + 1;
    lastUsableInt = rangeEndInt - 1;
    usableHostAddresses = totalAddresses - 2;
  }

  const binaryAddress = ipInt.toString(2).padStart(32, "0");
  const binaryOctets: [string, string, string, string] = [
    binaryAddress.slice(0, 8),
    binaryAddress.slice(8, 16),
    binaryAddress.slice(16, 24),
    binaryAddress.slice(24, 32),
  ];

  const networkAddress = formatIpv4(networkInt);

  return {
    inputAddress: formatIpv4(ipInt),
    inputInt: ipInt,
    prefix,
    cidrNotation: `${networkAddress}/${prefix}`,
    kind,
    networkAddress,
    networkInt,
    subnetMask: formatIpv4(subnetMaskInt),
    subnetMaskInt,
    wildcardMask: formatIpv4(wildcardMaskInt),
    wildcardMaskInt,
    broadcastAddress: broadcastInt === null ? null : formatIpv4(broadcastInt),
    broadcastInt,
    firstUsableAddress: formatIpv4(firstUsableInt),
    firstUsableInt,
    lastUsableAddress: formatIpv4(lastUsableInt),
    lastUsableInt,
    totalAddresses,
    usableHostAddresses,
    binaryAddress,
    binaryOctets,
    networkBitCount: prefix,
    hostBitCount,
  };
}

export function isAddressInSubnet(ipInt: number, networkInt: number, prefix: number): boolean {
  assertValidIpv4Int(ipInt);
  assertValidIpv4Int(networkInt);
  assertValidPrefix(prefix);

  const totalAddresses = 2 ** (32 - prefix);
  const alignedNetwork = Math.floor(networkInt / totalAddresses) * totalAddresses;
  return ipInt >= alignedNetwork && ipInt < alignedNetwork + totalAddresses;
}
