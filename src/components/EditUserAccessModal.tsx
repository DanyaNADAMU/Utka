'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { updateUserAccessAction } from '@/app/admin/users/actions';
import { useTranslation } from '@/i18n/LanguageProvider';

interface NodeAccess {
  id: string;
  name: string;
  tags: string[];
}

interface EditUserAccessModalProps {
  subscriptionId: string;
  nodes: NodeAccess[];
  currentAccess: { nodeId: string; inboundTag: string }[];
}

export default function EditUserAccessModal({
  subscriptionId,
  nodes,
  currentAccess,
}: EditUserAccessModalProps) {
  const dict = useTranslation();
  const [isOpen, setIsOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const router = useRouter();

  const [selected, setSelected] = useState<Set<string>>(new Set(
    currentAccess.map(a => `${a.nodeId}:${a.inboundTag}`)
  ));

  const handleToggle = (nodeId: string, tag: string) => {
    const key = `${nodeId}:${tag}`;
    const newSelected = new Set(selected);
    if (newSelected.has(key)) {
      newSelected.delete(key);
    } else {
      newSelected.add(key);
    }
    setSelected(newSelected);
  };

  const handleSave = async () => {
    setLoading(true);
    
    // Convert Set back to required format
    const accessMap = new Map<string, string[]>();
    Array.from(selected).forEach(key => {
      const [nodeId, tag] = key.split(':');
      if (!accessMap.has(nodeId)) {
        accessMap.set(nodeId, []);
      }
      accessMap.get(nodeId)!.push(tag);
    });

    const accessData = Array.from(accessMap.entries()).map(([nodeId, inboundTags]) => ({
      nodeId,
      inboundTags,
    }));

    // If a node was completely unselected, we should still include it with an empty array if we wanted to be explicit,
    // but the action parses the entire list of desired access. So omitting a node means no access on it, which is correct.

    try {
      const res = await updateUserAccessAction(subscriptionId, accessData);
      if (res.success) {
        setIsOpen(false);
        router.refresh();
      } else {
        alert(res.error || 'Error updating access');
      }
    } catch (err) {
      console.error(err);
      alert('Error updating access');
    } finally {
      setLoading(false);
    }
  };

  return (
    <>
      <button
        onClick={() => {
          setSelected(new Set(currentAccess.map(a => `${a.nodeId}:${a.inboundTag}`)));
          setIsOpen(true);
        }}
        className="px-4 py-2 bg-secondary hover:bg-accent text-secondary-foreground border border-border rounded-lg transition-colors font-medium text-sm flex items-center gap-2"
      >
        <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M12 6V4m0 2a2 2 0 100 4m0-4a2 2 0 110 4m-6 8a2 2 0 100-4m0 4a2 2 0 110-4m0 4v2m0-6V4m6 6v10m6-2a2 2 0 100-4m0 4a2 2 0 110-4m0 4v2m0-6V4" />
        </svg>
        {(dict.admin?.users?.profile as any)?.manage_access || "Manage Access"}
      </button>

      {isOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-scrim/70 backdrop-blur-sm animate-in fade-in duration-200">
          <div className="bg-card border border-border rounded-2xl w-full max-w-lg shadow-2xl flex flex-col max-h-[85vh]">
            <div className="p-6 border-b border-border flex items-center justify-between">
              <h2 className="text-xl font-bold text-foreground">
                {(dict.admin?.users?.profile as any)?.manage_access || "Manage Access"}
              </h2>
              <button
                onClick={() => setIsOpen(false)}
                className="text-muted-foreground hover:text-foreground transition-colors"
              >
                <svg className="w-6 h-6" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M6 18L18 6M6 6l12 12" />
                </svg>
              </button>
            </div>

            <div className="p-6 overflow-y-auto space-y-6">
              {nodes.map(node => (
                <div key={node.id} className="space-y-3">
                  <h3 className="text-sm font-semibold text-foreground uppercase tracking-wider">{node.name}</h3>
                  <div className="bg-background border border-border rounded-xl divide-y divide-border">
                    {node.tags.map(tag => {
                      const key = `${node.id}:${tag}`;
                      const isChecked = selected.has(key);
                      return (
                        <label key={tag} className="flex items-center gap-3 p-3 cursor-pointer hover:bg-muted transition-colors">
                          <div className="relative flex items-center">
                            <input
                              type="checkbox"
                              className="peer sr-only"
                              checked={isChecked}
                              onChange={() => handleToggle(node.id, tag)}
                            />
                            <div className="w-5 h-5 border-2 border-border rounded bg-transparent peer-checked:bg-primary peer-checked:border-primary transition-all flex items-center justify-center">
                              <svg className={`w-3 h-3 text-primary-foreground pointer-events-none ${isChecked ? 'opacity-100' : 'opacity-0'}`} fill="none" stroke="currentColor" viewBox="0 0 24 24">
                                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="3" d="M5 13l4 4L19 7" />
                              </svg>
                            </div>
                          </div>
                          <span className="text-sm text-foreground">{tag}</span>
                        </label>
                      );
                    })}
                    {node.tags.length === 0 && (
                      <div className="p-3 text-sm text-muted-foreground italic">No inbounds available</div>
                    )}
                  </div>
                </div>
              ))}
              
              {nodes.length === 0 && (
                <div className="text-center py-4 text-muted-foreground">
                  No active servers found.
                </div>
              )}
            </div>

            <div className="p-6 border-t border-border flex justify-end gap-3 bg-card rounded-b-2xl mt-auto">
              <button
                onClick={() => setIsOpen(false)}
                className="px-4 py-2 text-foreground hover:bg-muted rounded-xl transition-colors font-medium text-sm"
              >
                {dict.common?.cancel || "Cancel"}
              </button>
              <button
                onClick={handleSave}
                disabled={loading}
                className="px-4 py-2 bg-primary hover:bg-primary/90 text-primary-foreground rounded-xl transition-colors font-medium text-sm disabled:opacity-50 flex items-center gap-2"
              >
                {loading && (
                  <svg className="w-4 h-4 animate-spin" fill="none" viewBox="0 0 24 24">
                    <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4"></circle>
                    <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"></path>
                  </svg>
                )}
                {dict.common?.save || "Save Changes"}
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
