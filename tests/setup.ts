// The tests run with frozen values and arrays, so a function of the library that changes a value throws here
// (Value.freezeValues is false by default, because frozen values and arrays are slow in V8).
import { Value } from "../src/index.js";

Value.freezeValues = true;
