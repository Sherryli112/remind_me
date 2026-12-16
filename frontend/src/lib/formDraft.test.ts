import { isFormDirty, parseFormDraft, serializeFormDraft } from './formDraft';

type Form = { title: string; oneTimeAt: string };

const opened: Form = { title: '開會', oneTimeAt: '2026-12-16T10:00' };
const edited: Form = { title: '開會（改）', oneTimeAt: '2026-12-16T10:00' };

describe('草稿還原', () => {
  it('還原後保留打開時的快照：內容改過就算有改動，關閉要確認', () => {
    const raw = serializeFormDraft({ form: edited, editingId: 'r1', selectedGroupId: 'g1', snapshot: opened });
    const draft = parseFormDraft<Form>(raw);
    expect(draft).toEqual({ form: edited, editingId: 'r1', selectedGroupId: 'g1', snapshot: opened });
    expect(isFormDirty(draft!.form, draft!.snapshot)).toBe(true);
  });

  it('還原的內容跟快照一樣：沒有改動', () => {
    const draft = parseFormDraft<Form>(
      serializeFormDraft({ form: opened, editingId: 'r1', selectedGroupId: null, snapshot: opened }),
    );
    expect(isFormDirty(draft!.form, draft!.snapshot)).toBe(false);
  });

  it('舊版草稿沒有快照：snapshot 是 null', () => {
    const draft = parseFormDraft<Form>(JSON.stringify({ form: edited, editingId: null, selectedGroupId: null }));
    expect(draft).toEqual({ form: edited, editingId: null, selectedGroupId: null, snapshot: null });
  });

  it('沒有草稿、壞掉的草稿、沒有表單：不還原', () => {
    expect(parseFormDraft(null)).toBeNull();
    expect(parseFormDraft('{not json')).toBeNull();
    expect(parseFormDraft('{}')).toBeNull();
  });
});

describe('isFormDirty', () => {
  it('還沒有快照（沒在編輯）：不算改動', () => {
    expect(isFormDirty(edited, null)).toBe(false);
  });
});
