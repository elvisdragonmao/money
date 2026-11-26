import { institutionMarks } from "@/ui/institutions";
export default function InstitutionMark({ source }: { source?: string }) {
	const mark = source && institutionMarks.get(source);
	return mark ? <img className="institution-mark" src={`/institutions/${mark}`} alt="" width="22" height="22" /> : null;
}
