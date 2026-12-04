import * as XLSX from 'xlsx';
import { MCQTest } from '../types';
import { getEffectiveTestEndMs, parseRecordTimestampMs } from './studentRecord';

export function getTestStartTimestampMs(
  test: Pick<MCQTest, 'scheduledReleaseAt' | 'createdAt'>,
): number | null {
  const scheduledMs = parseRecordTimestampMs(test.scheduledReleaseAt);
  if (scheduledMs !== null) return scheduledMs;
  return parseRecordTimestampMs(test.createdAt);
}

export function toLocalDateInputValue(ms: number | null): string {
  if (ms === null || Number.isNaN(ms)) return '';
  const d = new Date(ms);
  if (Number.isNaN(d.getTime())) return '';
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

export function formatShortDateTime(ms: number): string {
  const d = new Date(ms);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleString(undefined, {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function formatShortTimeOnly(ms: number): string {
  const d = new Date(ms);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleTimeString(undefined, {
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function formatPaperTimeSlot(
  test: Pick<MCQTest, 'scheduledReleaseAt' | 'scheduledEndAt' | 'durationMinutes' | 'createdAt'>,
): string {
  const startMs = getTestStartTimestampMs(test);
  const endMs = getEffectiveTestEndMs(test);
  if (startMs === null && endMs === null) return 'Time not set';
  if (startMs !== null && endMs !== null) {
    const sameDay = toLocalDateInputValue(startMs) === toLocalDateInputValue(endMs);
    if (sameDay) {
      return `${formatShortDateTime(startMs)} – ${formatShortTimeOnly(endMs)}`;
    }
    return `${formatShortDateTime(startMs)} → ${formatShortDateTime(endMs)}`;
  }
  if (startMs !== null) return formatShortDateTime(startMs);
  return `Closes ${formatShortDateTime(endMs!)}`;
}

export type TimeOfDaySlot = 'all' | 'morning' | 'afternoon' | 'evening';

export function matchesTimeOfDaySlot(
  test: Pick<MCQTest, 'scheduledReleaseAt' | 'createdAt'>,
  slot: TimeOfDaySlot,
): boolean {
  if (slot === 'all') return true;
  const startMs = getTestStartTimestampMs(test);
  if (startMs === null) return false;
  const hour = new Date(startMs).getHours();
  if (slot === 'morning') return hour < 12;
  if (slot === 'afternoon') return hour >= 12 && hour < 17;
  return hour >= 17;
}

export interface ExcelResultExportRow {
  rollNo: string;
  studentName: string;
  grade: string;
  subject: string;
  paperTitle: string;
  paperTime: string;
  attendanceStatus: 'Present' | 'Absent' | 'Not Appeared Yet' | 'Cancelled';
  obtainedMarks: number;
  totalMarks: number;
  percentage: number;
  passStatus: 'Pass' | 'Fail' | 'Absent' | 'Cancelled' | 'Pending';
  correctCount: number;
  wrongCount: number;
  skippedCount: number;
  releaseStatus: string;
  timestampLabel: string;
}

export interface ExportTestResultsExcelInput {
  filenameBase?: string;
  classLabel: string;
  dateLabel: string;
  paperTitle: string;
  paperTimeLabel: string;
  subjectLabel: string;
  passingPercentage: number;
  includeAbsentSummary: boolean;
  summary: {
    totalEnrolledStudents: number | null;
    totalTestsCount: number;
    presentCount: number;
    cancelledCount: number;
    absentCount: number | null;
    notAppearedLiveCount?: number;
    passCount: number;
    failAppearedCount: number;
    averagePercentage: number;
    highestPercentage: number;
    lowestPercentage: number;
    attendanceRatePercentage: number | null;
  };
  rows: ExcelResultExportRow[];
}

function sanitizeFilenamePart(value: string): string {
  return value
    .replace(/[^a-zA-Z0-9_-]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 48);
}

export function exportTestResultsToExcel(input: ExportTestResultsExcelInput): void {
  const {
    filenameBase,
    classLabel,
    dateLabel,
    paperTitle,
    paperTimeLabel,
    subjectLabel,
    passingPercentage,
    includeAbsentSummary,
    summary,
    rows,
  } = input;

  const workbook = XLSX.utils.book_new();
  const exportedAt = new Date().toLocaleString();

  // -------------------------------------------------------------------------
  // Sheet 1: Complete Class Result & Attendance Sheet
  // -------------------------------------------------------------------------
  const resultSheetAoA: Array<Array<string | number>> = [
    ['MERITEXAM — CLASS RESULT, ATTENDANCE & MARKS SHEET'],
    [
      'Class:',
      classLabel,
      'Paper:',
      paperTitle,
      'Subject:',
      subjectLabel,
      'Passing %:',
      `${passingPercentage}%`,
    ],
    [
      'Paper Date / Time:',
      paperTimeLabel,
      'Date Filter:',
      dateLabel,
      'Tests Count:',
      summary.totalTestsCount,
      'Exported At:',
      exportedAt,
    ],
    [
      includeAbsentSummary ? 'Total Enrolled Students:' : 'Roster Scope:',
      summary.totalEnrolledStudents !== null ? summary.totalEnrolledStudents : 'Teacher Submissions',
      'Present (Test Given):',
      summary.presentCount,
      includeAbsentSummary ? 'Absent (Missed):' : 'Attendance Mode:',
      summary.absentCount !== null ? summary.absentCount : 'Submissions Only',
      'Cancelled:',
      summary.cancelledCount,
    ],
    [
      'Passed Students:',
      summary.passCount,
      'Failed (Appeared):',
      summary.failAppearedCount,
      'Class Average %:',
      `${summary.averagePercentage}%`,
      'Highest %:',
      `${summary.highestPercentage}%`,
    ],
    [],
    [
      'Sr. No.',
      'Roll No. / ID',
      'Student Name',
      'Class',
      'Subject',
      'Paper Title',
      'Paper Date & Time',
      'Attendance Status',
      'Obtained Marks',
      'Total Marks',
      'Percentage (%)',
      'Pass / Fail',
      'Correct MCQs',
      'Wrong MCQs',
      'Skipped / Left',
      'Result Status',
      'Submitted / Closed At',
    ],
  ];

  rows.forEach((row, index) => {
    resultSheetAoA.push([
      index + 1,
      row.rollNo,
      row.studentName,
      row.grade,
      row.subject,
      row.paperTitle,
      row.paperTime,
      row.attendanceStatus,
      row.obtainedMarks,
      row.totalMarks,
      row.percentage,
      row.passStatus,
      row.correctCount,
      row.wrongCount,
      row.skippedCount,
      row.releaseStatus,
      row.timestampLabel,
    ]);
  });

  if (rows.length > 0) {
    const avgMarksObtained =
      Math.round((rows.reduce((acc, r) => acc + r.obtainedMarks, 0) / rows.length) * 100) / 100;
    const avgMarksTotal =
      Math.round((rows.reduce((acc, r) => acc + r.totalMarks, 0) / rows.length) * 100) / 100;
    const avgRowPct =
      Math.round((rows.reduce((acc, r) => acc + r.percentage, 0) / rows.length) * 10) / 10;
    resultSheetAoA.push([]);
    resultSheetAoA.push([
      'SUMMARY',
      '',
      `Total Rows: ${rows.length}`,
      classLabel,
      subjectLabel,
      `Present: ${summary.presentCount}${
        summary.absentCount !== null ? ` | Absent: ${summary.absentCount}` : ''
      }${summary.cancelledCount > 0 ? ` | Cancelled: ${summary.cancelledCount}` : ''}`,
      '',
      summary.attendanceRatePercentage !== null
        ? `Attendance: ${summary.attendanceRatePercentage}%`
        : 'Submissions Only',
      avgMarksObtained,
      avgMarksTotal,
      avgRowPct,
      `Pass: ${summary.passCount} | Fail: ${summary.failAppearedCount}`,
      '',
      '',
      '',
      '',
      '',
    ]);
  }

  const wsResults = XLSX.utils.aoa_to_sheet(resultSheetAoA);
  wsResults['!cols'] = [
    { wch: 9 },
    { wch: 16 },
    { wch: 24 },
    { wch: 11 },
    { wch: 18 },
    { wch: 30 },
    { wch: 24 },
    { wch: 18 },
    { wch: 15 },
    { wch: 13 },
    { wch: 15 },
    { wch: 14 },
    { wch: 13 },
    { wch: 12 },
    { wch: 14 },
    { wch: 18 },
    { wch: 22 },
  ];
  wsResults['!merges'] = [{ s: { r: 0, c: 0 }, e: { r: 0, c: 16 } }];
  wsResults['!autofilter'] = {
    ref: `A7:Q${Math.max(7, 7 + rows.length)}`,
  };
  XLSX.utils.book_append_sheet(workbook, wsResults, 'Result Sheet');

  // -------------------------------------------------------------------------
  // Sheet 2: Attendance & Score Summary
  // -------------------------------------------------------------------------
  const appearedTotal = summary.presentCount + summary.cancelledCount;
  const passRatePct =
    summary.presentCount > 0
      ? Math.round((summary.passCount / summary.presentCount) * 1000) / 10
      : 0;

  const summaryAoA: Array<Array<string | number>> = [
    ['EXAMINATION RESULT SUMMARY REPORT'],
    ['Generated By', 'MeritExam Portal'],
    ['Exported At', exportedAt],
    [],
    ['Metric', 'Value'],
    ['Class Filter', classLabel],
    ['Subject', subjectLabel],
    ['Paper Title', paperTitle],
    ['Paper Date & Time', paperTimeLabel],
    ['Date Filter', dateLabel],
    ['Total Tests Included', summary.totalTestsCount],
    [
      'Total Approved / Enrolled Students',
      summary.totalEnrolledStudents !== null ? summary.totalEnrolledStudents : 'N/A (Teacher View)',
    ],
    ['Present (Submitted Test)', summary.presentCount],
    ['Auto-Cancelled Attempts', summary.cancelledCount],
    ['Total Students Who Attempted', appearedTotal],
    [
      'Absent (Missed Test)',
      summary.absentCount !== null ? summary.absentCount : 'N/A (Teacher View)',
    ],
    ...(typeof summary.notAppearedLiveCount === 'number' && summary.notAppearedLiveCount > 0
      ? [['Not Appeared Yet (Test Still Open)', summary.notAppearedLiveCount]]
      : []),
    [
      'Attendance Percentage (%)',
      summary.attendanceRatePercentage !== null ? `${summary.attendanceRatePercentage}%` : 'N/A',
    ],
    ['Passing Percentage Threshold', `${passingPercentage}%`],
    ['Passed Students (Present)', summary.passCount],
    ['Failed Students (Present)', summary.failAppearedCount],
    ['Pass Rate Among Present (%)', `${passRatePct}%`],
    ['Average Percentage (Present)', `${summary.averagePercentage}%`],
    ['Highest Percentage (Present)', `${summary.highestPercentage}%`],
    ['Lowest Percentage (Present)', `${summary.lowestPercentage}%`],
  ];

  const wsSummary = XLSX.utils.aoa_to_sheet(summaryAoA);
  wsSummary['!cols'] = [{ wch: 36 }, { wch: 42 }];
  wsSummary['!merges'] = [{ s: { r: 0, c: 0 }, e: { r: 0, c: 1 } }];
  XLSX.utils.book_append_sheet(workbook, wsSummary, 'Summary');

  // -------------------------------------------------------------------------
  // Sheet 3: Absent / Not Appeared Students List (for Admin Roster Export)
  // -------------------------------------------------------------------------
  if (includeAbsentSummary) {
    const absentOnly = rows.filter(
      (r) => r.attendanceStatus === 'Absent' || r.attendanceStatus === 'Not Appeared Yet',
    );
    const absentAoA: Array<Array<string | number>> = [
      ['ABSENT / NOT APPEARED STUDENTS LIST'],
      ['Class:', classLabel, 'Paper:', paperTitle, 'Date / Time:', paperTimeLabel],
      [],
      [
        'Sr. No.',
        'Roll No. / ID',
        'Student Name',
        'Class',
        'Subject',
        'Paper Title',
        'Paper Date & Time',
        'Status',
        'Obtained Marks',
        'Total Marks',
        'Percentage (%)',
      ],
    ];

    if (absentOnly.length === 0) {
      absentAoA.push([
        1,
        '-',
        'All enrolled students appeared in the selected test(s).',
        classLabel,
        subjectLabel,
        paperTitle,
        paperTimeLabel,
        '100% Attendance',
        0,
        0,
        0,
      ]);
    } else {
      absentOnly.forEach((row, idx) => {
        absentAoA.push([
          idx + 1,
          row.rollNo,
          row.studentName,
          row.grade,
          row.subject,
          row.paperTitle,
          row.paperTime,
          row.attendanceStatus,
          row.obtainedMarks,
          row.totalMarks,
          row.percentage,
        ]);
      });
    }

    const wsAbsent = XLSX.utils.aoa_to_sheet(absentAoA);
    wsAbsent['!cols'] = [
      { wch: 9 },
      { wch: 16 },
      { wch: 28 },
      { wch: 12 },
      { wch: 18 },
      { wch: 30 },
      { wch: 24 },
      { wch: 18 },
      { wch: 15 },
      { wch: 13 },
      { wch: 15 },
    ];
    wsAbsent['!merges'] = [{ s: { r: 0, c: 0 }, e: { r: 0, c: 10 } }];
    XLSX.utils.book_append_sheet(workbook, wsAbsent, 'Absent Students');
  }

  const stamp = toLocalDateInputValue(Date.now()) || 'export';
  const cleanBase = sanitizeFilenamePart(
    filenameBase || `Result_${classLabel}_${paperTitle}`,
  );
  const finalName = `${cleanBase || 'Result_Sheet'}_${stamp}.xlsx`;
  XLSX.writeFile(workbook, finalName);
}
