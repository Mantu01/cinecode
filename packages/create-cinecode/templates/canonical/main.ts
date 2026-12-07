import { compose, solid, text } from "cinecode";

export default compose(
  { name: "{{PROJECT_NAME}}", size: "{{WIDTH}}x{{HEIGHT}}", fps: {{FPS}}, duration: "5s" },
  [
    solid("#0f172a"),
    text("Hello Cinecode", { fontSize: 64, color: "#f8fafc", anchor: "center" }),
  ],
);
