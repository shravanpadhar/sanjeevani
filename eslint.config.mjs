import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";

const config = [
  ...nextVitals,
  ...nextTs,
  { ignores: [".next/**", "node_modules/**", "coverage/**", "ml/**", "next-env.d.ts"] },
  {
    // The agent and the detector must never see ground truth.
    files: ["src/agent/**", "src/detect/**"],
    rules: {
      "no-restricted-imports": [
        "error",
        {
          patterns: [
            { group: ["@/sim/truth", "**/sim/truth", "../sim/truth", "./truth"], message: "Agent/detector code must not import ground truth (src/sim/truth.ts)." },
          ],
        },
      ],
    },
  },
];
export default config;
