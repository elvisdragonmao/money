import type { ComponentProps } from "react";

/** Every data table shares the same row heights, borders and type sizes (ui/table.css); pass a modifier class for column widths. */
export function Table({ className = "", ...props }: ComponentProps<"table">) {
	return <table className={`data-table ${className}`} {...props} />;
}
