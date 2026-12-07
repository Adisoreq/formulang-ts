/**
 * The warning of the Units standard (docs/standards/units/README.md#warnings).
 *
 * @module
 */
import type { IExpressionNode } from "../abstractions/processing.js";
import { ExpressionKind } from "../abstractions/processing.js";
import type { WarningCheck } from "../core/index.js";
import { UnitsWarningCode } from "./names.js";

const EQUALITY: Readonly<Record<string, string>> = { EQU: "==", NEQ: "!=" };

/** Whether the node is a unit literal (`250cm`, a call of `QTY` written as a literal). */
const isUnitLiteral = (node: IExpressionNode): boolean =>
  node.kind === ExpressionKind.FunctionCall && node.literal !== undefined;

/**
 * `QUANTITY_EQUALITY`: an operand of `==`, `!=` or `<>` is a unit literal. One warning for every such operator of
 * the sequence, also in the bodies of lambdas.
 */
export const quantityEqualityCheck: WarningCheck = (root, report) => {
  const visit = (node: IExpressionNode): void => {
    if (node.kind === ExpressionKind.FunctionCall) {
      const operator = EQUALITY[node.name];
      if (operator !== undefined && node.children.length === 2 && node.children.some(isUnitLiteral)) {
        report(
          UnitsWarningCode.QuantityEquality,
          `"${operator}" compares quantities with their units, so 100cm ${operator} 1m is ` +
            `${operator === "==" ? "false" : "true"}. Use EQUIV(a, b) to compare quantities in different units.`,
        );
      }
    }
    if (node.kind === ExpressionKind.Lambda) visit(node.body.root);
    for (const child of node.children) visit(child);
  };
  visit(root);
};
