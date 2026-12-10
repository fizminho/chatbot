import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
const read=p=>readFileSync(new URL(p,import.meta.url),"utf8");
describe("responsive and accessibility parity",()=>{
 const app=read("../frontend/src/App.tsx");
 const css=read("../frontend/src/accessibility-parity.css");
 const plan=read("../docs/UI_FEATURE_PARITY_RESTORATION_PLAN.md");
 it("provides a keyboard skip link and focusable main content",()=>{
  expect(app).toContain('import "./accessibility-parity.css"');
  expect(app).toContain('href="#main-content"');
  expect(app).toContain('id="main-content" tabIndex={-1}');
  expect(css).toContain(".skip-link:focus");
  expect(css).toContain(".main-content:focus{outline:2px solid var(--color-accent)");
  expect(app.indexOf('className="skip-link"')).toBeLessThan(app.indexOf("<header"));
 });
 it("keeps the portfolio navigation active while a position detail is open",()=>{
  expect(app).toContain('active === "position" ? "overview" : active');
  expect(app).toContain("aria-current={activeSection === section.id ? \"page\" : undefined}");
 });
 it("supports horizontally scrollable touch navigation on mobile",()=>{
  expect(css).toContain("overflow-x:auto");
  expect(css).toContain("scroll-snap-type:x proximity");
  expect(css).toContain(".nav-link:focus-visible");
  expect(css).toContain("scroll-snap-align:start");
  expect(css).toContain("min-height:44px");
  expect(css).not.toContain("touch-action:pan-y");
 });
 it("retains legacy assets until parity review and tracks the phased PR sequence",()=>{
  expect(plan).toContain("Legacy DOM assets are retained");
  expect(plan).toContain("| UI-P0.1 | #259 | Merged |");
  expect(plan).toContain("| UI-P3.1 | #268 | Merged |");
  expect(plan).toContain("| UI-P4.1 | #269 | This PR |");
 });
});
