"use client";

import { useState } from "react";
import Modal from "@/components/ui/Modal";
import Button from "@/components/ui/Button";

interface LocationModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSave: (location: string) => Promise<void> | void;
}

const REGIONS = [
  "Metro Manila",
  "Cebu",
  "Davao",
  "Central Luzon",
  "Calabarzon",
  "Western Visayas",
  "Northern Mindanao",
];

export default function LocationModal({
  isOpen,
  onClose,
  onSave,
}: LocationModalProps) {
  const [selected, setSelected] = useState("");
  const [isSaving, setIsSaving] = useState(false);

  const handleSave = async () => {
    if (!selected) return;
    setIsSaving(true);
    await onSave(selected);
    setIsSaving(false);
    onClose();
  };

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      dismissible={!isSaving}
      tone="gold"
      eyebrow="REGION FILTER"
      title="Set Your Operating Region"
      subtitle="Find the highest value bids near your hub."
      footer={
        <>
          <Button variant="ghost-dark" onClick={onClose} disabled={isSaving}>
            Cancel
          </Button>
          <Button
            variant="gold-dark"
            onClick={handleSave}
            disabled={!selected || isSaving}
          >
            {isSaving ? "Saving..." : "Confirm Location"}
          </Button>
        </>
      }
    >
      <div className="grid grid-cols-1 gap-2 max-h-[48vh] overflow-y-auto pr-1">
        {REGIONS.map((region) => {
          const isActive = selected === region;
          return (
            <button
              key={region}
              type="button"
              onClick={() => setSelected(region)}
              className={`flex items-center justify-between px-4 py-3 rounded-md border-[1.5px] transition-all text-left ${
                isActive
                  ? "border-primary bg-primary/10 text-primary"
                  : "border-slate-700 bg-surface-deep text-slate-300 hover:border-slate-500 hover:text-white"
              }`}
            >
              <span className="font-mono text-xs font-bold uppercase tracking-wider">
                {region}
              </span>
              {isActive ? (
                <span className="font-mono text-[10px] font-bold tracking-widest text-primary">
                  [ SELECTED ]
                </span>
              ) : (
                <span className="w-3.5 h-3.5 rounded-sm border border-slate-500" />
              )}
            </button>
          );
        })}
      </div>
    </Modal>
  );
}
