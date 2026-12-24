# Changelog

## 0.1.0 — unreleased

- **First version.** A path goes down the sheet by selector, `@name prelude` and property, `/@media print/h1/color`,
  as they are written, but for their comments and with one space for any white space. A declaration's value is its
  text, `!important` included; a rule's is a Map; a statement's (`@import url(x)`) is null; the sheet's own, at `""`,
  is its text. It passes all seven laws of the stenography suite.
- **`add`, `remove` and `amend`**, and no `shifted`: no step is a position.
- **PostCSS reads, and nothing it prints is written**: its printer escapes `<style>` in a comment, so every byte of an
  edit is the caller's or the sheet's own.
- **What CSS cannot hold is refused** as `edit-unrepresentable`: an open quote, comment or bracket, a line break in a
  quoted string, an empty step, an empty value but for a custom property. PostCSS takes some of these, and a browser
  then loses the next declaration.
- **Every edit is read back, the whole sheet with it**: `red; top: 0` is `edit-read-back`.
- **A step found twice under one parent** is refused as `edit-target-repeated`, and so is everything below it.
- **A comment goes with what it belongs to**: a removal takes those alone on the lines directly above and the one
  after it on its line. A value written keeps the comments at its two ends, and replaces one in its middle.
- **A rule written changes only what differs in it**, in one splice.
- **New text copies the sheet's style**: the gap, the colon, one line or many, the last semicolon, the indent, the line
  ending. A property goes after the last property, a rule after the last rule, an `@import` after the last statement.
- **A sheet PostCSS cannot read**, or one nested more than 500 deep, opens with the one path `""`, to be written whole;
  any other path is `sheet-malformed`.
- **Node 22 or later**, as `engines` says.
- **`sheet(text)`** answers the reading the writer itself uses: every rule and declaration with its place in the text.
