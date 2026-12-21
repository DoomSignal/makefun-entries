// Fastest Phone Normalizer entry.
//
// Reads the one input file in /input and writes the matching file in
// /output, one answer per input line: the number in E.164 form, or
// INVALID. The work is a single pass over the input bytes; no line is
// ever turned into a string.
//
// A line is read in the order the bounty sets: an extension tail is
// recognised and dropped, noise characters are removed, one
// international prefix (+, 00 or 011) is taken, the calling code is
// looked up in the table below, one trunk 0 is dropped where the table
// says so, and the national number's length and first digit are
// checked.

import { readdirSync, readFileSync, writeFileSync } from "node:fs";

// The 46 calling codes of the bounty, each with its trunk prefix
// (1 when a leading 0 is dropped, 0 when there is none) and the
// lengths its national number may have.
const TABLE = [
  [1, 0, [10]],
  [20, 1, [8, 9, 10]],
  [27, 1, [9]],
  [30, 0, [10]],
  [31, 1, [9]],
  [32, 1, [8, 9]],
  [33, 1, [9]],
  [34, 0, [9]],
  [39, 0, [6, 7, 8, 9, 10, 11]],
  [40, 1, [9]],
  [41, 1, [9]],
  [44, 1, [9, 10]],
  [45, 0, [8]],
  [46, 1, [7, 8, 9]],
  [47, 0, [8]],
  [48, 0, [9]],
  [49, 1, [6, 7, 8, 9, 10, 11]],
  [51, 1, [8, 9]],
  [52, 0, [10]],
  [55, 1, [10, 11]],
  [56, 0, [9]],
  [60, 1, [8, 9, 10]],
  [61, 1, [9]],
  [64, 1, [8, 9, 10]],
  [65, 0, [8]],
  [66, 1, [8, 9]],
  [81, 1, [9, 10]],
  [82, 1, [8, 9, 10]],
  [84, 1, [9, 10]],
  [86, 1, [10, 11]],
  [90, 1, [10]],
  [91, 1, [10]],
  [92, 1, [9, 10]],
  [94, 1, [9]],
  [212, 1, [9]],
  [234, 1, [8, 10]],
  [254, 1, [9]],
  [351, 0, [9]],
  [353, 1, [7, 8, 9]],
  [380, 1, [9]],
  [420, 0, [9]],
  [852, 0, [8]],
  [886, 1, [8, 9]],
  [966, 1, [9]],
  [971, 1, [8, 9]],
  [972, 1, [8, 9]],
];

// Lookup by calling code value. Each entry packs the trunk flag in
// bit 0 and a bitmask of allowed national lengths above it, so the
// length test is one shift and one AND. Two-digit and three-digit
// codes live in their own arrays; the only one-digit code is 1.
const TWO = new Int32Array(100);
const THREE = new Int32Array(1000);
for (const [code, trunk, lengths] of TABLE) {
  let packed = trunk;
  for (const length of lengths) packed |= 1 << (length + 1);
  if (code >= 100) THREE[code] = packed;
  else if (code >= 10) TWO[code] = packed;
}

const INVALID = [73, 78, 86, 65, 76, 73, 68, 10]; // "INVALID\n"

// Does the tail starting at i hold the word, letters in any case?
function wordAt(input, i, end, word) {
  if (i + word.length > end) return false;
  for (let k = 0; k < word.length; k++) {
    if ((input[i + k] | 32) !== word.charCodeAt(k)) return false;
  }
  return true;
}

// The extension markers, longest first so "ext." wins over "ext".
const MARKERS = ["extension", "ext.", "ext", "x"];

function normalize(input, output, outPos, start, end, digits) {
  // Step 1: the extension. The first letter or # starts a tail that
  // must be a marker, blanks, 1 to 6 digits, blanks, end of line.
  let numberEnd = end;
  for (let i = start; i < end; i++) {
    const c = input[i];
    if (c === 35 || (c >= 65 && c <= 90) || (c >= 97 && c <= 122)) {
      let j = -1;
      if (c === 35) {
        j = i + 1;
      } else {
        for (const marker of MARKERS) {
          if (wordAt(input, i, end, marker)) {
            j = i + marker.length;
            break;
          }
        }
      }
      if (j < 0) return -1;
      while (j < end && (input[j] === 32 || input[j] === 9)) j++;
      let count = 0;
      while (j < end && input[j] >= 48 && input[j] <= 57) {
        j++;
        count++;
      }
      if (count < 1 || count > 6) return -1;
      while (j < end && (input[j] === 32 || input[j] === 9)) j++;
      if (j !== end) return -1;
      numberEnd = i;
      break;
    }
  }

  // Step 2: the characters. Digits are kept; one + may stand before
  // any digit; spaces, tabs, hyphens, dots, slashes and brackets are
  // noise; anything else settles the line as INVALID.
  let n = 0;
  let plus = false;
  for (let i = start; i < numberEnd; i++) {
    const c = input[i];
    if (c >= 48 && c <= 57) {
      digits[n++] = c - 48;
    } else if (c === 43) {
      if (plus || n > 0) return -1;
      plus = true;
    } else if (
      c !== 32 && c !== 9 && c !== 45 && c !== 46 && c !== 47 &&
      c !== 40 && c !== 41
    ) {
      return -1;
    }
  }
  if (n === 0) return -1;

  // Step 3: the international prefix. Only one is taken.
  let offset = 0;
  if (!plus) {
    if (n >= 2 && digits[0] === 0 && digits[1] === 0) {
      offset = 2;
    } else if (
      n >= 3 && digits[0] === 0 && digits[1] === 1 && digits[2] === 1
    ) {
      offset = 3;
    } else if (digits[0] === 0) {
      return -1;
    } else if (n === 10 && digits[0] >= 2) {
      // Ten digits with no prefix are a North American number.
      output[outPos++] = 43;
      output[outPos++] = 49;
      for (let i = 0; i < 10; i++) output[outPos++] = digits[i] + 48;
      output[outPos++] = 10;
      return outPos;
    }
  }

  // Step 4: the calling code. No code in the table begins with
  // another, so at most one of the three lengths can fit.
  const rest = n - offset;
  let code = 0;
  let codeLength = 0;
  let packed = 0;
  if (rest >= 1 && digits[offset] === 1) {
    code = 1;
    codeLength = 1;
    packed = 1 << 11; // no trunk, national length 10
  } else if (rest >= 2) {
    const two = digits[offset] * 10 + digits[offset + 1];
    if (TWO[two] !== 0) {
      code = two;
      codeLength = 2;
      packed = TWO[two];
    } else if (rest >= 3) {
      const three = two * 10 + digits[offset + 2];
      if (THREE[three] !== 0) {
        code = three;
        codeLength = 3;
        packed = THREE[three];
      }
    }
  }
  if (codeLength === 0) return -1;

  // Step 5: one trunk 0 is dropped where the table gives one.
  let national = offset + codeLength;
  if ((packed & 1) === 1 && digits[national] === 0) national++;

  // Step 6: the national number's length and first digit. Italy
  // (+39) keeps a leading 0; under +1 the first digit is 2 to 9.
  const length = n - national;
  if (length < 0 || ((packed >> (length + 1)) & 1) === 0) return -1;
  if (digits[national] === 0 && code !== 39) return -1;
  if (code === 1 && digits[national] < 2) return -1;

  // Step 7: +, the calling code and the national number.
  output[outPos++] = 43;
  for (let i = offset; i < offset + codeLength; i++) {
    output[outPos++] = digits[i] + 48;
  }
  for (let i = national; i < n; i++) output[outPos++] = digits[i] + 48;
  output[outPos++] = 10;
  return outPos;
}

function run(input) {
  let output = Buffer.alloc(input.length + 65536);
  let outPos = 0;
  const digits = new Int32Array(80);
  let start = 0;
  for (let i = 0; i <= input.length; i++) {
    if (i === input.length) {
      if (start === i) break; // a trailing LF ends the last line
    } else if (input[i] !== 10) {
      continue;
    }
    let end = i;
    if (end > start && input[end - 1] === 13) end--; // CR LF
    if (outPos + 32 > output.length) {
      const bigger = Buffer.alloc(output.length * 2);
      output.copy(bigger);
      output = bigger;
    }
    const next = normalize(input, output, outPos, start, end, digits);
    if (next < 0) {
      for (const byte of INVALID) output[outPos++] = byte;
    } else {
      outPos = next;
    }
    start = i + 1;
  }
  return output.subarray(0, outPos);
}

const name = readdirSync("/input")[0];
const input = readFileSync("/input/" + name);
writeFileSync("/output/" + name.replace(/\.in$/, ".out"), run(input));
