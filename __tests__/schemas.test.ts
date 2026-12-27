import { describe, it, expect } from "vitest";
import * as fc from "fast-check";
import {
  VALID_DIMENSIONS,
  PROPERTY_FILTER_OPERATORS,
  buildPropertyFilters,
  dimensionSchema,
  propertyFilterSchema,
} from "../src/schemas.js";

describe("dimensionSchema", () => {
  it.each(["event:page", "visit:country_name", "event:props:plan", "event:props: plan"])(
    "accepts %j",
    (dimension) => {
      expect(dimensionSchema.safeParse(dimension).success).toBe(true);
    },
  );

  it.each(["event:nonsense", "event:props:"])("rejects %j", (dimension) => {
    expect(dimensionSchema.safeParse(dimension).success).toBe(false);
  });
});

describe("propertyFilterSchema", () => {
  it("accepts every built-in dimension as a property and sends it to Plausible as is", () => {
    for (const property of VALID_DIMENSIONS) {
      const parsed = propertyFilterSchema.parse({ property, values: ["x"] });
      expect(buildPropertyFilters([parsed])).toEqual([["is", property, ["x"]]]);
    }
  });

  it("rejects an unknown dimension-like property instead of prefixing it", () => {
    const result = propertyFilterSchema.safeParse({
      property: "visit:chanel",
      values: ["Organic Search"],
    });
    expect(result.success).toBe(false);
  });

  // Plausible rejects negated goal filters.
  it.each(PROPERTY_FILTER_OPERATORS)(
    "accepts event:goal with %s only if it is not negated",
    (operator) => {
      const result = propertyFilterSchema.safeParse({
        property: "event:goal",
        operator,
        values: ["Signup"],
      });
      expect(result.success).toBe(operator === "is" || operator === "contains");
    },
  );
});

describe("buildPropertyFilters", () => {
  it("builds the same filter from a bare name and from the event:props: target it produced", async () => {
    await fc.assert(
      fc.property(fc.stringMatching(/^[a-z_]{1,20}$/), (name) => {
        const fromName = buildPropertyFilters([{ property: name, values: ["x"] }]);
        expect(fromName).toEqual([["is", `event:props:${name}`, ["x"]]]);
        expect(buildPropertyFilters([{ property: `event:props:${name}`, values: ["x"] }])).toEqual(
          fromName,
        );
      }),
    );
  });
});
