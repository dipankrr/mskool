import { StudentSheetProvider } from "@/features/attendance/desk/student-sheet";

export default function AttendanceLayout({ children }: { children: React.ReactNode }) {
  return <StudentSheetProvider>{children}</StudentSheetProvider>;
}
