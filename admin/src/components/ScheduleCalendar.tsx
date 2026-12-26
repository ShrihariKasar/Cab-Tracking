import React, { useState } from 'react';

interface ScheduleItem {
  id: string;
  scheduledAt: string;
  status: string;
}

interface Props {
  schedules: ScheduleItem[];
  selectedDate: string;
  onSelectDate: (dateStr: string) => void;
}

export const ScheduleCalendar: React.FC<Props> = ({ schedules, selectedDate, onSelectDate }) => {
  const initial = selectedDate ? new Date(`${selectedDate}T00:00:00`) : new Date();
  const [viewYear, setViewYear] = useState(initial.getFullYear());
  const [viewMonth, setViewMonth] = useState(initial.getMonth());

  const firstDay = new Date(viewYear, viewMonth, 1).getDay();
  const daysInMonth = new Date(viewYear, viewMonth + 1, 0).getDate();
  const todayStr = new Date().toISOString().slice(0, 10);

  const countByDate: Record<string, number> = {};
  schedules.forEach((s) => {
    if (s.status === 'CANCELLED') return;
    const d = String(s.scheduledAt || '').slice(0, 10);
    if (d) countByDate[d] = (countByDate[d] || 0) + 1;
  });

  const prevMonth = () => {
    if (viewMonth === 0) {
      setViewYear((y) => y - 1);
      setViewMonth(11);
    } else {
      setViewMonth((m) => m - 1);
    }
  };

  const nextMonth = () => {
    if (viewMonth === 11) {
      setViewYear((y) => y + 1);
      setViewMonth(0);
    } else {
      setViewMonth((m) => m + 1);
    }
  };

  const monthTitle = new Date(viewYear, viewMonth, 1).toLocaleDateString('en-GB', { month: 'long', year: 'numeric' });
  const cells: Array<number | null> = [
    ...Array.from({ length: firstDay }, () => null),
    ...Array.from({ length: daysInMonth }, (_, i) => i + 1),
  ];

  return (
    <div style={{ background: '#fff', border: '1px solid #e2e8f0', borderRadius: 14, padding: 14 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 }}>
        <strong style={{ fontSize: 15, color: '#0f172a' }}>{monthTitle}</strong>
        <div style={{ display: 'flex', gap: 6 }}>
          <button type="button" onClick={prevMonth} style={btnStyle}>&lt;</button>
          <button
            type="button"
            onClick={() => {
              const now = new Date();
              setViewYear(now.getFullYear());
              setViewMonth(now.getMonth());
              onSelectDate(todayStr);
            }}
            style={btnStyle}
          >
            Today
          </button>
          <button type="button" onClick={nextMonth} style={btnStyle}>&gt;</button>
        </div>
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(7, minmax(0, 1fr))', gap: 4, textAlign: 'center', fontSize: 11, fontWeight: 700, color: '#64748b', marginBottom: 6 }}>
        {['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].map((d) => (
          <div key={d}>{d}</div>
        ))}
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(7, minmax(0, 1fr))', gap: 4 }}>
        {cells.map((day, idx) => {
          if (day === null) return <div key={`empty-${idx}`} />;
          const mm = String(viewMonth + 1).padStart(2, '0');
          const dd = String(day).padStart(2, '0');
          const dateStr = `${viewYear}-${mm}-${dd}`;
          const cnt = countByDate[dateStr] || 0;
          const isSel = selectedDate === dateStr;
          const isToday = todayStr === dateStr;

          return (
            <button
              key={dateStr}
              type="button"
              onClick={() => onSelectDate(dateStr)}
              style={{
                minHeight: 44,
                borderRadius: 10,
                border: isSel ? '2px solid #0f172a' : isToday ? '1px solid #10b981' : '1px solid #e2e8f0',
                background: isSel ? '#0f172a' : cnt > 0 ? '#ecfdf5' : '#fff',
                color: isSel ? '#fff' : '#0f172a',
                display: 'flex',
                flexDirection: 'column',
                alignItems: 'center',
                justifyContent: 'center',
                gap: 2,
                cursor: 'pointer',
                padding: '4px 2px',
                fontSize: 13,
                fontWeight: isSel || isToday ? 800 : 600,
              }}
            >
              <span>{day}</span>
              {cnt > 0 && (
                <span style={{ fontSize: 10, fontWeight: 700, padding: '1px 6px', borderRadius: 999, background: isSel ? '#10b981' : '#d1fae5', color: '#065f46' }}>
                  {cnt}
                </span>
              )}
            </button>
          );
        })}
      </div>
    </div>
  );
};

const btnStyle: React.CSSProperties = {
  background: '#f8fafc',
  border: '1px solid #cbd5e1',
  borderRadius: 6,
  padding: '4px 10px',
  fontSize: 12,
  fontWeight: 700,
  cursor: 'pointer',
  color: '#0f172a',
};
