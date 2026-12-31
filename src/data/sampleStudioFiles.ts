import { StudioFile } from "@/src/types/chat";

/** Sample File Studio content: invented figures, only to show a table and its chart. */
const SERVICES: Array<[string, string, number, number]> = [
  ["الموارد البشرية", "Ressources humaines", 420000, 398000],
  ["المعلوميات", "Informatique", 360000, 291000],
  ["الصيانة", "Maintenance", 310000, 305000],
  ["التكوين", "Formation", 180000, 124000],
  ["الأرشيف", "Archives", 95000, 71000],
];

export function createSampleStudioFiles(): StudioFile[] {
  const now = Date.now();
  return [
    {
      id: "studio_example_budget",
      name: "exemple-budget.xlsx",
      type: "spreadsheet",
      updatedAt: now,
      spreadsheet: {
        sheetName: "مثال",
        columns: ["المصلحة", "Service", "الميزانية (درهم)", "المصروف (درهم)", "نسبة الإنجاز %"],
        rows: SERVICES.map(([ar, fr, budget, spent]) => [ar, fr, budget, spent, Math.round((1000 * spent) / budget) / 10]),
      },
    },
    {
      id: "studio_example_budget_chart",
      name: "مثال: الميزانية والمصروف",
      type: "chart",
      updatedAt: now - 1000,
      chart: {
        chartType: "bar",
        subtitle: "أرقام للتوضيح فقط · chiffres d'exemple",
        xKey: "label",
        series: [
          { key: "budget", label: "الميزانية", color: "#e8501f" },
          { key: "spent", label: "المصروف", color: "#00929a" },
        ],
        data: SERVICES.map(([ar, , budget, spent]) => ({ label: ar, budget, spent })),
      },
    },
  ];
}
