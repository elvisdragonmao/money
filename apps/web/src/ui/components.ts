// Shared UI building blocks. Import from "@/ui/components"; each group lives in its own file.
export * from "./AccountName";
export * from "./hooks/useDismissDetails";
export * from "./primitives/Button";
export * from "./primitives/Dialog";
export * from "./primitives/form";
export * from "./primitives/layout";
export * from "./primitives/Pagination";
export * from "./primitives/Table";
export * from "./primitives/Tabs";
export * from "./rowToggle";

export type Notify = (message: string, undo?: () => void) => void;
