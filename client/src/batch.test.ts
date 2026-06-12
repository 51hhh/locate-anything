import { describe, expect, it } from "vitest";
import { entriesFromFiles, hydrateBatchItems } from "./batch";

describe("batch dataset artifacts", () => {
  it("keeps hidden trash-named images because they can be valid dataset files", () => {
    const entries = entriesFromFiles([
      makeFile("good.jpg", "images/good.jpg"),
      makeFile(".trashed-123-bad.jpg", "images/.trashed-123-bad.jpg"),
    ]);

    expect(entries).toEqual([
      { image_id: "_trashed-123-bad", path: "images/.trashed-123-bad.jpg" },
      { image_id: "good", path: "images/good.jpg" },
    ]);
  });

  it("hydrates trash-named manifest rows as normal runnable images", () => {
    const items = hydrateBatchItems([
      { image_id: "bad", path: "images/.trashed-123-bad.jpg" },
    ], [
      makeFile(".trashed-123-bad.jpg", "images/.trashed-123-bad.jpg"),
    ]);

    expect(items[0].status).toBe("pending");
    expect(items[0].file?.name).toBe(".trashed-123-bad.jpg");
    expect(items[0].error).toBeUndefined();
  });
});

function makeFile(name: string, relativePath: string): File {
  const blob = new Blob(["x"], { type: "image/jpeg" });
  Object.defineProperty(blob, "name", { value: name });
  Object.defineProperty(blob, "lastModified", { value: Date.now() });
  Object.defineProperty(blob, "webkitRelativePath", { value: relativePath });
  return blob as File;
}
