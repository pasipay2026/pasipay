export function normalizePayoutName(value: string) {
  return value
    .normalize("NFKC")
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, " ")
    .replace(/\b(MR|MS|MRS|DR|LTD|LIMITED|UGANDA|CO|COMPANY)\b/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export function normalizeUgandaMobileNumber(value: string) {
  const compact = value.trim().replace(/[\s()-]/g, "");
  if (/^\+256[0-9]{9}$/.test(compact)) return compact.slice(1);
  if (/^256[0-9]{9}$/.test(compact)) return compact;
  if (/^0[0-9]{9}$/.test(compact)) return `256${compact.slice(1)}`;
  throw new RangeError("A valid Uganda Mobile Money number is required.");
}

export function normalizePayoutBusinessMobile(country: "UG" | "NG", value: string) {
  if (country === "UG") return normalizeUgandaMobileNumber(value);

  const compact = value.trim().replace(/[\s()-]/g, "");
  if (/^\+234[0-9]{10}$/.test(compact)) return compact.slice(1);
  if (/^234[0-9]{10}$/.test(compact)) return compact;
  if (/^0[0-9]{10}$/.test(compact)) return `234${compact.slice(1)}`;
  throw new RangeError("A valid Nigeria business mobile number is required.");
}

export function normalizePayoutDestination(input: {
  country: string;
  destinationType: string;
  accountBank: string;
  accountNumber: string;
}) {
  const accountNumber = input.accountNumber.trim();
  if (input.destinationType === "paypal") {
    if ((input.country !== "UG" && input.country !== "NG")
      || input.accountBank.trim() !== ""
      || accountNumber.length > 254
      || !/^[^\s@]+@[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?(?:\.[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?)+$/.test(accountNumber)) {
      throw new RangeError("Enter a valid PayPal email address.");
    }
    return { accountBank: null, accountNumber: accountNumber.toLowerCase() };
  }
  if (input.country === "UG"
    && (input.destinationType === "mtn_momo" || input.destinationType === "airtel_momo")) {
    const expectedProvider = input.destinationType === "mtn_momo" ? "MTN" : "AIRTEL";
    if (input.accountBank.trim().toUpperCase() !== expectedProvider) {
      throw new RangeError("The mobile-money provider does not match the selected destination.");
    }
    return {
      accountBank: expectedProvider,
      accountNumber: normalizeUgandaMobileNumber(accountNumber),
    };
  }
  if (input.destinationType !== "bank") {
    throw new RangeError("The payout destination type is invalid.");
  }
  if (input.country !== "UG" && input.country !== "NG") {
    throw new RangeError("The payout country is invalid.");
  }

  const accountBank = input.accountBank.trim().toUpperCase();
  if (!/^[A-Z0-9_-]{1,32}$/.test(accountBank) || !/^[0-9]{6,34}$/.test(accountNumber)) {
    throw new RangeError("A valid bank code and account number are required.");
  }
  return { accountBank, accountNumber };
}

export function maskPayoutDestination(value: string, destinationType: string) {
  if (destinationType === "paypal") {
    const separator = value.lastIndexOf("@");
    if (separator <= 0 || separator === value.length - 1) {
      throw new RangeError("A valid PayPal email address is required to mask this destination.");
    }
    const domain = value.slice(separator + 1);
    return `***@${domain}`;
  }
  return `****${value.slice(-4)}`;
}
