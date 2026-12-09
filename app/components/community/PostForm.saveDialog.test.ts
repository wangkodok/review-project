import { describe, expect, it } from "vitest";
import { getPostFormSaveDialog } from "./PostForm";

describe("getPostFormSaveDialog", () => {
  it("makes saving without the attempted photo explicit", () => {
    const dialog = getPostFormSaveDialog({
      isEditMode: false,
      hasAttachmentError: true,
      hasSelectedImage: false,
    });

    expect(dialog.description).toContain("사진 없이");
    expect(dialog.confirmLabel).toBe("사진 없이 저장");
    expect(dialog.cancelLabel).toBe("계속 작성");
  });

  it.each([
    { isEditMode: false, hasAttachmentError: false, hasSelectedImage: false, label: "저장" },
    { isEditMode: false, hasAttachmentError: false, hasSelectedImage: true, label: "저장" },
    { isEditMode: false, hasAttachmentError: true, hasSelectedImage: true, label: "저장" },
    { isEditMode: true, hasAttachmentError: true, hasSelectedImage: false, label: "저장하기" },
  ])("preserves normal confirmation for $isEditMode/$hasAttachmentError/$hasSelectedImage", ({
    label,
    ...state
  }) => {
    const dialog = getPostFormSaveDialog(state);

    expect(dialog.description).not.toContain("사진 없이");
    expect(dialog.confirmLabel).toBe(label);
  });
});
