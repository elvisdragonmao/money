import { flowCode } from "@em-money/core/flowNumbers";
import { useState } from "react";
import { type Transaction, type Workspace } from "@em-money/core/model";
import { allowedFlowSides, flowLabels, flowsFor, linkOf } from "@em-money/core/fundFlows";
import { Checkbox, Field, Select } from "@/ui/components";

export default function AdvanceLinkFields({ row, data }: { row: Transaction; data: Workspace }) {
	const flows = flowsFor(data).filter(flow => flow.kind !== "transfer");
	const link = linkOf(row, flows);
	const draft = row.fundingDraft;
	const [enabled, setEnabled] = useState(draft?.enabled ?? !!link);
	const [mode, setMode] = useState(draft?.mode ?? (link ? "existing" : "new"));
	const [id] = useState(draft?.id ?? `F-${crypto.randomUUID().slice(0, 8).toUpperCase()}`);
	const [flowId, setFlowId] = useState(draft?.flowId ?? link?.id ?? "");
	const [chosenKind, setFundingKind] = useState<"advance" | "resale" | undefined>(draft?.kind);
	const fundingKind = chosenKind ?? (row.category === "轉賣" ? "resale" : "advance");
	const originalKind = draft?.originalKind ?? row.kind;
	const incoming = ["income", "repayment"].includes(originalKind);
	const selected = flows.find(flow => flow.id === flowId);
	const sides = selected ? allowedFlowSides({ ...row, kind: originalKind }, selected, data) : [];
	return (
		<fieldset className="space-y-3 border-t border-base-300 pt-4">
			<input type="hidden" name="fundingId" value={id} />
			<label className="check-label">
				<Checkbox name="fundingEnabled" checked={enabled} onChange={event => setEnabled(event.target.checked)} />
				連結代墊或轉賣資金流向
			</label>
			{enabled && (
				<div className="form-grid">
					<Field label="往來項目">
						<Select name="fundingMode" value={mode} onChange={event => setMode(event.target.value as typeof mode)}>
							<option value="new">建立新的項目</option>
							<option value="existing">連結既有項目</option>
						</Select>
					</Field>
					{mode === "new" ? (
						<>
							<Field label="項目類型">
								<Select name="fundingKind" value={fundingKind} onChange={event => setFundingKind(event.target.value as "advance" | "resale")}>
									<option value="advance">代墊或代購</option>
									<option value="resale">商品轉賣</option>
								</Select>
							</Field>
							<Field label={fundingKind === "resale" ? "買家或銷售平台" : "往來對象"}>
								<input name="fundingPerson" className="input field-control" defaultValue={draft?.person ?? row.counterparty} required />
							</Field>
							<Field label={fundingKind === "resale" ? "進貨來源或商品" : "店家或用途"}>
								<input name="fundingMerchant" className="input field-control" defaultValue={draft?.merchant ?? row.name} required />
							</Field>
							<Field label={fundingKind === "resale" ? (incoming ? "預計總成本" : "預計銷售收入") : incoming ? "預計代購金額" : "預計收回金額"}>
								<input name="fundingExpected" className="input field-control" type="number" min="0" step="any" defaultValue={draft?.expected ?? row.amount} required />
							</Field>
						</>
					) : (
						<>
							<Field label="既有資金流向" wide>
								<Select name="fundingFlow" value={flowId} onChange={event => setFlowId(event.target.value)} required>
									<option value="">選擇項目</option>
									{flows.map(flow => (
										<option key={flow.id} value={flow.id}>
											{flowCode(flow)} · {flowLabels[flow.kind]} · {flow.name}
										</option>
									))}
								</Select>
							</Field>
							<Field label="對應環節">
								<Select name="fundingSide" defaultValue={draft?.side ?? link?.side ?? (sides.length === 1 ? sides[0].side : "")} key={flowId} required>
									<option value="">選擇環節</option>
									{sides.map(side => (
										<option key={side.side} value={side.side}>
											{side.label}
										</option>
									))}
								</Select>
							</Field>
						</>
					)}
				</div>
			)}
		</fieldset>
	);
}
