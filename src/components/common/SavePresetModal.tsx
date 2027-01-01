import React, { useState } from 'react';
import { X } from 'lucide-react';
import { createCustomPreset } from '../../services/firestoreService';
import { useWorkspace } from '../../context/WorkspaceContext';
import type { DipModule } from '../../types/dies';

interface SavePresetModalProps {
  open: boolean;
  onClose: () => void;
  module: Exclude<DipModule, 'transform' | 'batch' | 'compression'>;
  parameters: Record<string, unknown>;
  onSaved?: () => void;
}

export function SavePresetModal({ open, onClose, module, parameters, onSaved }: SavePresetModalProps) {
  const { notify } = useWorkspace();
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [saving, setSaving] = useState(false);

  if (!open) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;
    setSaving(true);
    try {
      await createCustomPreset({
        name: name.trim(),
        description: description.trim(),
        module,
        parameters,
      });
      notify('success', 'Preset saved', `"${name.trim()}" is now available in your presets.`);
      setName('');
      setDescription('');
      onSaved?.();
      onClose();
    } catch {
      notify('error', 'Save failed', 'Verify your email and sign in to save custom presets.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4">
      <div className="w-full max-w-md rounded-2xl border border-[#DFE3EA] bg-white p-6 shadow-xl dark:border-[#262B36] dark:bg-[#171A21]">
        <div className="flex items-center justify-between">
          <h2 className="text-base font-semibold text-[#14171F] dark:text-[#F1F3F7]">
            Save Custom Preset
          </h2>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1 text-[#7A8291] hover:bg-[#F1F3F6] dark:hover:bg-[#222732]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="mt-4 space-y-4">
          <div>
            <label className="mb-1 block text-xs font-medium text-[#2A303C] dark:text-[#D5DAE2]">
              Preset Name
            </label>
            <input
              type="text"
              required
              maxLength={80}
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="e.g. Low-Light Crisp Recovery"
              className="w-full rounded-xl border border-[#DCE0E8] bg-[#F9FAFB] px-3 py-2 text-sm text-[#14171F] outline-none focus:border-[#4F5CEB] focus:bg-white dark:border-[#2E3442] dark:bg-[#1E222B] dark:text-[#F1F3F7]"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-[#2A303C] dark:text-[#D5DAE2]">
              Description
            </label>
            <textarea
              rows={2}
              maxLength={240}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Short note about when to use these parameters"
              className="w-full rounded-xl border border-[#DCE0E8] bg-[#F9FAFB] px-3 py-2 text-sm text-[#14171F] outline-none focus:border-[#4F5CEB] focus:bg-white dark:border-[#2E3442] dark:bg-[#1E222B] dark:text-[#F1F3F7]"
            />
          </div>
          <div className="flex items-center justify-end gap-2 pt-1">
            <button
              type="button"
              onClick={onClose}
              className="rounded-xl border border-[#DCE0E8] px-4 py-2 text-xs font-medium text-[#4F5665] hover:bg-[#F5F6F8] dark:border-[#2E3442] dark:text-[#C4CAD4] dark:hover:bg-[#222732]"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving || !name.trim()}
              className="rounded-xl bg-[#4F5CEB] px-4 py-2 text-xs font-medium text-white hover:bg-[#404CD6] disabled:opacity-50"
            >
              {saving ? 'Saving...' : 'Save Preset'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
