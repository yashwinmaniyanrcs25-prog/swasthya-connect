const MONTH_NAMES = [
  "Jan",
  "Feb",
  "Mar",
  "Apr",
  "May",
  "Jun",
  "Jul",
  "Aug",
  "Sep",
  "Oct",
  "Nov",
  "Dec",
];

export function getTodayDateString(now = new Date()) {
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, "0");
  const d = String(now.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

export function isLeapYear(year) {
  return (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
}

export function getDaysInMonth(year, month) {
  if (month === 2) return isLeapYear(year) ? 29 : 28;
  if ([4, 6, 9, 11].includes(month)) return 30;
  return 31;
}

/**
 * Strictly validates an optional YYYY-MM-DD date of birth without UTC parsing quirks.
 * Rejects impossible calendar dates, years before 1900, and future dates.
 */
export function validateDob(dob, now = new Date()) {
  if (dob === undefined || dob === null || dob === "") {
    return { valid: true, value: "", error: "" };
  }
  if (typeof dob !== "string") {
    return { valid: false, value: "", error: "Date of birth must be a YYYY-MM-DD string." };
  }

  const trimmed = dob.trim();
  if (!trimmed) {
    return { valid: true, value: "", error: "" };
  }

  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(trimmed);
  if (!match) {
    return {
      valid: false,
      value: trimmed,
      error: "Date of birth must use YYYY-MM-DD format.",
    };
  }

  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);

  if (year < 1900) {
    return {
      valid: false,
      value: trimmed,
      error: "Birth year must be 1900 or later.",
    };
  }

  if (month < 1 || month > 12) {
    return {
      valid: false,
      value: trimmed,
      error: "Birth month must be between 01 and 12.",
    };
  }

  const maxDay = getDaysInMonth(year, month);
  if (day < 1 || day > maxDay) {
    return {
      valid: false,
      value: trimmed,
      error: "Date of birth is not a valid calendar date.",
    };
  }

  const todayStr = getTodayDateString(now);
  if (trimmed > todayStr) {
    return {
      valid: false,
      value: trimmed,
      error: "Date of birth cannot be in the future.",
    };
  }

  return { valid: true, value: trimmed, error: "" };
}

/**
 * Formats a valid YYYY-MM-DD date as "12 Dec 2000".
 * Returns "Date of birth needs correction" for invalid stored dates.
 */
export function formatDobDisplay(dob, now = new Date()) {
  if (!dob || (typeof dob === "string" && !dob.trim())) {
    return "";
  }
  const check = validateDob(dob, now);
  if (!check.valid) {
    return "Date of birth needs correction";
  }
  const [y, m, d] = check.value.split("-").map(Number);
  return `${d} ${MONTH_NAMES[m - 1]} ${y}`;
}
