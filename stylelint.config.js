// Colors live in theme files only. Everything else uses semantic tokens (var(--…)).
export default {
    extends: ["stylelint-config-standard"],
    rules: {
        "color-no-hex": true,
        "color-named": "never",
        "function-disallowed-list": ["rgb", "rgba", "hsl", "hsla", "oklch", "lab", "lch", "hwb"],
        "selector-class-pattern": null,
        "custom-property-pattern": null,
        "no-descending-specificity": null,
    },
    overrides: [
        {
            files: ["src/ui/theme/themes/*.css"],
            rules: { "color-no-hex": null, "function-disallowed-list": null },
        },
    ],
};
