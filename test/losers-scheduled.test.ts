import {describe,expect,it} from "vitest";
import {countWeekdaySessions,expectedCompletedSessionDate} from "../src/calc/losers/scheduled";

describe("Daily Losers scheduled session helpers",()=>{
 it("counts weekdays after the drop date and excludes weekends",()=>{
  expect(countWeekdaySessions("2026-12-04","2026-12-07")).toBe(1);
  expect(countWeekdaySessions("2026-12-01","2026-12-04")).toBe(3);
  expect(countWeekdaySessions("2026-12-04","2026-12-04")).toBe(0);
 });
 it("fails closed for invalid dates",()=>{
  expect(countWeekdaySessions("not-a-date","2026-12-04")).toBe(0);
  expect(countWeekdaySessions("2026-12-05","2026-12-04")).toBe(0);
 });
 it("uses the same-day Bursa close and the previous completed US weekday",()=>{
  expect(expectedCompletedSessionDate("MY","2026-12-04")).toBe("2026-12-04");
  expect(expectedCompletedSessionDate("MY","2026-12-05")).toBe("2026-12-04");
  expect(expectedCompletedSessionDate("MY","2026-12-06")).toBe("2026-12-04");
  expect(expectedCompletedSessionDate("US","2026-12-04")).toBe("2026-12-03");
  expect(expectedCompletedSessionDate("US","2026-12-07")).toBe("2026-12-04");
  expect(expectedCompletedSessionDate("US","bad")).toBeNull();
 });
});
