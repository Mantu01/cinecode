const directivePattern = /^\s*eslint-(enable|disable)/;

function isDirective(comment) {
  return directivePattern.test(comment.value);
}

const noComments = {
  meta: {
    type: "suggestion",
    docs: {
      description: "Disallow non-JSDoc block comments; keep only JSDoc, shebangs, directives, and concise single-line comments.",
    },
    schema: [],
    messages: {
      unexpected: "Block comment is not allowed; use JSDoc (/** ... */) or concise single-line comments.",
    },
  },
  create(context) {
    return {
      Program() {
        for (const comment of context.sourceCode.getAllComments()) {
          if (comment.type === "Shebang" || comment.type === "Line") continue;
          if (isDirective(comment)) continue;
          if (comment.type === "Block" && comment.value.startsWith("*")) continue;
          context.report({ node: comment, messageId: "unexpected" });
        }
      },
    };
  },
};

export const plugin = {
  meta: { name: "@repo/no-comments" },
  rules: { "no-comments": noComments },
};
