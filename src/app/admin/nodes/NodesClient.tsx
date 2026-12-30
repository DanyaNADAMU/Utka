'use client';

import { useState, useTransition } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { createNode, deleteNode, getNodeConfigInstructions } from './actions';
import { Plus, Edit2, Trash2, FileCode, Copy, Check, X } from 'lucide-react';
import { Node } from '@prisma/client';
import { useTrafficStream } from '@/components/TrafficStreamContext';

export default function NodesClient({ 
  initialNodes, 
  dict,
  nodeStatus
}: { 
  initialNodes: Node[]; 
  dict: any;
  nodeStatus: Record<string, boolean>;
}) {
  const router = useRouter();
  const { trafficData } = useTrafficStream();
  const currentStatus = { ...nodeStatus, ...(trafficData.nodes || {}) };
  const [nodes, setNodes] = useState<Node[]>(initialNodes);
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingNode, setEditingNode] = useState<Node | null>(null);
  const [isPending, startTransition] = useTransition();

  // Instructions modal state
  const [instructionsNode, setInstructionsNode] = useState<Node | null>(null);
  const [instructionsData, setInstructionsData] = useState<any>(null);
  const [activeTab, setActiveTab] = useState<'master' | 'node' | 'reported'>('master');
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  const [formData, setFormData] = useState({
    name: '',
    address: '',
    port: '443',
    xrayPort: '8443',
    apiHost: '',
    adminUuid: '',
    realityServerName: '',
    realityPubKey: '',
    realityPrivKey: '',
    realityShortId: '',
    isActive: true,
  });

  const openInstructions = async (node: Node) => {
    setInstructionsNode(node);
    setActiveTab('master');
    try {
      const data = await getNodeConfigInstructions(node.id);
      setInstructionsData(data);
    } catch (err) {
      console.error("Error loading instructions:", err);
    }
  };

  const closeInstructions = () => {
    setInstructionsNode(null);
    setInstructionsData(null);
  };

  const handleCopy = (text: string, key: string) => {
    navigator.clipboard.writeText(text);
    setCopiedKey(key);
    setTimeout(() => {
      setCopiedKey(null);
    }, 2000);
  };

  const openCreateModal = () => {
    setFormData({
      name: '',
      address: '',
      port: '443',
      xrayPort: '8443',
      apiHost: '',
      adminUuid: '',
      realityServerName: '',
      realityPubKey: '',
      realityPrivKey: '',
      realityShortId: '',
      isActive: true,
    });
    setIsModalOpen(true);
  };

  const closeModal = () => {
    setIsModalOpen(false);
    setEditingNode(null);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    startTransition(async () => {
      try {
        const payload = {
          name: formData.name,
          address: formData.address,
          port: parseInt(formData.port) || 443,
          xrayPort: parseInt(formData.xrayPort) || 8443,
          apiHost: formData.apiHost,
          adminUuid: formData.adminUuid,
          realityServerName: formData.realityServerName,
          realityPubKey: formData.realityPubKey,
          realityPrivKey: formData.realityPrivKey,
          realityShortId: formData.realityShortId,
          isActive: formData.isActive,
        };

        const targetNode = await createNode(payload);
        setNodes([targetNode, ...nodes]);
        closeModal();

        // Open setup instructions automatically after saving
        await openInstructions(targetNode);
      } catch (err) {
        console.error(err);
        alert(dict.common.error);
      }
    });
  };

  const handleDelete = async (id: string) => {
    if (confirm(dict.admin.nodes.delete_confirm)) {
      startTransition(async () => {
        try {
          await deleteNode(id);
          setNodes(nodes.filter(n => n.id !== id));
        } catch (err) {
          console.error(err);
          alert(dict.common.error);
        }
      });
    }
  };

  return (
    <div>
      <div className="mb-4 flex justify-end">
        <button
          onClick={() => openCreateModal()}
          className="bg-primary hover:bg-primary/90 text-primary-foreground px-4 py-2 rounded-lg font-medium transition-colors flex items-center space-x-2 shadow-lg shadow-primary/20"
        >
          <Plus size={18} />
          <span>{dict.admin.nodes.add_node}</span>
        </button>
      </div>

      <div className="bg-card border border-border rounded-xl overflow-hidden shadow-xl">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse whitespace-nowrap">
            <thead>
              <tr className="bg-muted text-muted-foreground text-sm border-b border-border">
                <th className="p-4 font-medium text-muted-foreground">{dict.admin.nodes.table.name}</th>
                <th className="p-4 font-medium text-muted-foreground">{dict.admin.nodes.table.address}</th>
                <th className="p-4 font-medium text-muted-foreground">{dict.admin.nodes.table.port}</th>
                <th className="p-4 font-medium text-muted-foreground">Xray Port</th>
                <th className="p-4 font-medium text-muted-foreground">{dict.admin.nodes.table.status}</th>
                <th className="p-4 font-medium text-muted-foreground">Connection</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {nodes.map(node => {
                const isMasterNode = (node as any).isMaster || node.apiHost?.includes('api.sock');
                return (
                <tr 
                  key={node.id} 
                  onClick={() => router.push(`/admin/nodes/${node.id}`)}
                  className="hover:bg-muted transition-colors cursor-pointer"
                >
                  <td className="p-4 text-foreground font-medium flex items-center space-x-2">
                    <span>{node.name}</span>
                    {isMasterNode && (
                      <span className="inline-flex items-center px-2 py-0.5 rounded text-xs font-semibold bg-muted text-muted-foreground border border-primary/40">
                        Master
                      </span>
                    )}
                  </td>
                  <td className="p-4 text-foreground">{node.address}</td>
                  <td className="p-4 text-foreground">{node.port}</td>
                  <td className="p-4 text-foreground font-mono text-sm">{(node as any).xrayPort || 8443}</td>
                  <td className="p-4">
                    {node.isActive ? (
                      <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-medium bg-primary text-primary border border-primary">
                        Active
                      </span>
                    ) : (
                      <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-medium bg-muted text-muted-foreground border border-border">
                        Inactive
                      </span>
                    )}
                  </td>
                  <td className="p-4">
                    <div className="flex items-center space-x-2">
                      <div className={`w-2 h-2 rounded-full ${currentStatus[node.id] ? 'bg-primary shadow-[0_0_10px_rgba(16,185,129,0.5)]' : 'bg-destructive shadow-[0_0_10px_rgba(239,68,68,0.5)]'}`}></div>
                      <span className={`text-sm font-medium ${currentStatus[node.id] ? 'text-primary' : 'text-destructive'}`}>
                        {currentStatus[node.id] ? 'Online' : 'Offline'}
                      </span>
                    </div>
                  </td>
                </tr>
              );
              })}
              {nodes.length === 0 && (
                <tr>
                  <td colSpan={6} className="p-8 text-center text-muted-foreground">
                    No nodes found.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Edit / Create Node Modal */}
      {isModalOpen && (
        <div className="fixed inset-0 bg-scrim/70 backdrop-blur-sm flex items-center justify-center p-4 z-50">
          <div className="bg-card border border-border rounded-2xl w-full max-w-lg shadow-2xl overflow-hidden flex flex-col max-h-[90vh]">
            <div className="p-6 border-b border-border">
              <h2 className="text-xl font-bold text-foreground">
                {dict.admin.nodes.add_node}
              </h2>
            </div>
            
            <div className="p-6 overflow-y-auto custom-scrollbar flex-1">
              <form id="node-form" onSubmit={handleSubmit} className="space-y-4">
                <div>
                  <label className="block text-sm font-medium text-foreground mb-1">{dict.admin.nodes.form.name}</label>
                  <input
                    type="text"
                    required
                    value={formData.name}
                    onChange={(e) => setFormData({ ...formData, name: e.target.value })}
                    className="w-full bg-background border border-border rounded-lg px-4 py-2.5 text-foreground focus:outline-none focus:border-primary focus:ring-1 focus:ring-ring transition-all"
                  />
                </div>
                
                <div>
                  <label className="block text-sm font-medium text-foreground mb-1">{dict.admin.nodes.form.address}</label>
                  <input
                    type="text"
                    required
                    value={formData.address}
                    onChange={(e) => setFormData({ ...formData, address: e.target.value })}
                    className="w-full bg-background border border-border rounded-lg px-4 py-2.5 text-foreground focus:outline-none focus:border-primary focus:ring-1 focus:ring-ring transition-all"
                  />
                </div>

                <div className="grid grid-cols-2 gap-4">
                  <div>
                    <label className="block text-sm font-medium text-foreground mb-1">{dict.admin.nodes.form.port || "Public Port (HAProxy)"}</label>
                    <input
                      type="number"
                      required
                      value={formData.port}
                      onChange={(e) => setFormData({ ...formData, port: e.target.value })}
                      className="w-full bg-background border border-border rounded-lg px-4 py-2.5 text-foreground focus:outline-none focus:border-primary focus:ring-1 focus:ring-ring transition-all"
                      placeholder="e.g. 443"
                    />
                  </div>
                  <div>
                    <label className="block text-sm font-medium text-foreground mb-1">{dict.admin.nodes.form.xrayPort || "Internal Xray Port"}</label>
                    <input
                      type="number"
                      required
                      value={formData.xrayPort}
                      onChange={(e) => setFormData({ ...formData, xrayPort: e.target.value })}
                      className="w-full bg-background border border-border rounded-lg px-4 py-2.5 text-foreground focus:outline-none focus:border-primary focus:ring-1 focus:ring-ring transition-all"
                      placeholder="e.g. 8443"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-sm font-medium text-foreground mb-1">{dict.admin.nodes.form.adminUuid}</label>
                  <input
                    type="text"
                    value={formData.adminUuid}
                    onChange={(e) => setFormData({ ...formData, adminUuid: e.target.value })}
                    className="w-full bg-background border border-border rounded-lg px-4 py-2.5 text-foreground focus:outline-none focus:border-primary focus:ring-1 focus:ring-ring transition-all font-mono text-sm"
                    placeholder="Auto-generated if left empty"
                  />
                </div>

                <div>
                  <label className="block text-sm font-medium text-foreground mb-1">{dict.admin.nodes.form.realityServerName}</label>
                  <input
                    type="text"
                    value={formData.realityServerName}
                    onChange={(e) => setFormData({ ...formData, realityServerName: e.target.value })}
                    className="w-full bg-background border border-border rounded-lg px-4 py-2.5 text-foreground focus:outline-none focus:border-primary focus:ring-1 focus:ring-ring transition-all"
                    placeholder="e.g. domain.com"
                  />
                </div>

                <div className="grid grid-cols-2 gap-4">
                  <div>
                    <label className="block text-sm font-medium text-foreground mb-1">{dict.admin.nodes.form.realityPubKey}</label>
                    <input
                      type="text"
                      value={formData.realityPubKey}
                      onChange={(e) => setFormData({ ...formData, realityPubKey: e.target.value })}
                      className="w-full bg-background border border-border rounded-lg px-4 py-2.5 text-foreground focus:outline-none focus:border-primary focus:ring-1 focus:ring-ring transition-all font-mono text-xs"
                      placeholder="Auto-generated"
                    />
                  </div>
                  <div>
                    <label className="block text-sm font-medium text-foreground mb-1">{dict.admin.nodes.form.realityPrivKey}</label>
                    <input
                      type="text"
                      value={formData.realityPrivKey}
                      onChange={(e) => setFormData({ ...formData, realityPrivKey: e.target.value })}
                      className="w-full bg-background border border-border rounded-lg px-4 py-2.5 text-foreground focus:outline-none focus:border-primary focus:ring-1 focus:ring-ring transition-all font-mono text-xs"
                      placeholder="Auto-generated"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-sm font-medium text-foreground mb-1">{dict.admin.nodes.form.realityShortId}</label>
                  <input
                    type="text"
                    value={formData.realityShortId}
                    onChange={(e) => setFormData({ ...formData, realityShortId: e.target.value })}
                    className="w-full bg-background border border-border rounded-lg px-4 py-2.5 text-foreground focus:outline-none focus:border-primary focus:ring-1 focus:ring-ring transition-all font-mono text-sm"
                    placeholder="Auto-generated"
                  />
                </div>

                <div className="flex items-center space-x-2 pt-2">
                  <input
                    type="checkbox"
                    id="isActive"
                    checked={formData.isActive}
                    onChange={(e) => setFormData({ ...formData, isActive: e.target.checked })}
                    className="w-4 h-4 rounded border-border text-primary focus:ring-ring bg-background cursor-pointer"
                  />
                  <label htmlFor="isActive" className="text-sm font-medium text-foreground cursor-pointer">
                    {dict.admin.nodes.form.isActive}
                  </label>
                </div>
              </form>
            </div>
            
            <div className="p-6 border-t border-border flex justify-end space-x-3 bg-card">
              <button
                type="button"
                onClick={closeModal}
                disabled={isPending}
                className="px-4 py-2 rounded-lg text-foreground hover:text-foreground hover:bg-muted font-medium transition-colors disabled:opacity-50"
              >
                {dict.common.cancel}
              </button>
              <button
                type="submit"
                form="node-form"
                disabled={isPending}
                className="bg-primary hover:bg-primary/90 text-primary-foreground px-6 py-2 rounded-lg font-medium transition-colors shadow-lg shadow-primary/20 disabled:opacity-50"
              >
                {isPending ? dict.common.loading : dict.common.save}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Setup Instructions Modal */}
      {instructionsNode && (
        <div className="fixed inset-0 bg-scrim/70 backdrop-blur-sm flex items-center justify-center p-4 z-50 animate-in fade-in duration-200">
          <div className="bg-card border border-border rounded-2xl w-full max-w-3xl shadow-2xl overflow-hidden flex flex-col max-h-[90vh]">
            <div className="p-6 border-b border-border flex items-center justify-between">
              <div>
                <h2 className="text-xl font-bold text-foreground flex items-center gap-2">
                  <FileCode className="text-primary" size={22} />
                  <span>{dict.admin.nodes.instructions_title || "Xray Setup Instructions"}</span>
                </h2>
                <p className="text-sm text-muted-foreground mt-0.5">
                  Node: <span className="text-primary font-medium">{instructionsNode.name}</span> (Public Port: {instructionsNode.port}, Internal Xray Port: {(instructionsNode as any).xrayPort || 8443})
                </p>
              </div>
              <button
                onClick={closeInstructions}
                className="text-muted-foreground hover:text-foreground p-2 rounded-lg hover:bg-muted transition-colors"
              >
                <X size={20} />
              </button>
            </div>

            {/* Tabs */}
            <div className="flex border-b border-border bg-background px-6 pt-2 space-x-2">
              <button
                onClick={() => setActiveTab('master')}
                className={`px-4 py-2.5 font-medium text-sm rounded-t-lg transition-colors flex items-center space-x-2 ${
                  activeTab === 'master'
                    ? 'bg-card text-primary border-t border-x border-border'
                    : 'text-muted-foreground hover:text-foreground hover:bg-card'
                }`}
              >
                <span>{dict.admin.nodes.master_tab || "Master (moscow-nadamudash)"}</span>
              </button>
              <button
                onClick={() => setActiveTab('node')}
                className={`px-4 py-2.5 font-medium text-sm rounded-t-lg transition-colors flex items-center space-x-2 ${
                  activeTab === 'node'
                    ? 'bg-card text-primary border-t border-x border-border'
                    : 'text-muted-foreground hover:text-foreground hover:bg-card'
                }`}
              >
                <span>{dict.admin.nodes.node_tab || "Node (ice-nadamudash-node)"}</span>
              </button>
            </div>

            <div className="p-6 overflow-y-auto custom-scrollbar flex-1 space-y-6">
              {!instructionsData ? (
                <div className="py-12 text-center text-muted-foreground">Loading instructions...</div>
              ) : activeTab === 'master' ? (
                <div className="space-y-6">
                  <p className="text-sm text-foreground bg-primary border border-primary rounded-lg p-3">
                    {dict.admin.nodes.master_desc || "Add these sections to /app/xray/config.json on Master:"}
                  </p>

                  {/* Master Inbound */}
                  <div className="space-y-2">
                    <div className="flex justify-between items-center">
                      <h4 className="text-sm font-semibold text-foreground">
                        {dict.admin.nodes.inbound_title || "1. inbounds section:"}
                      </h4>
                      <button
                        onClick={() => handleCopy(JSON.stringify(instructionsData.masterSnippets.inbound, null, 2), 'masterInbound')}
                        className="text-xs flex items-center space-x-1 text-muted-foreground hover:text-primary bg-muted px-2.5 py-1 rounded transition-colors"
                      >
                        {copiedKey === 'masterInbound' ? <Check size={14} className="text-primary" /> : <Copy size={14} />}
                        <span>{copiedKey === 'masterInbound' ? (dict.admin.nodes.copied || 'Copied!') : (dict.admin.nodes.copy_button || 'Copy')}</span>
                      </button>
                    </div>
                    <pre className="bg-background p-4 rounded-xl text-xs text-primary overflow-x-auto border border-border font-mono">
                      <code>{JSON.stringify(instructionsData.masterSnippets.inbound, null, 2)}</code>
                    </pre>
                  </div>

                  {/* Master Outbound */}
                  <div className="space-y-2">
                    <div className="flex justify-between items-center">
                      <h4 className="text-sm font-semibold text-foreground">
                        {dict.admin.nodes.outbound_title || "2. outbounds section:"}
                      </h4>
                      <button
                        onClick={() => handleCopy(JSON.stringify(instructionsData.masterSnippets.outbound, null, 2), 'masterOutbound')}
                        className="text-xs flex items-center space-x-1 text-muted-foreground hover:text-primary bg-muted px-2.5 py-1 rounded transition-colors"
                      >
                        {copiedKey === 'masterOutbound' ? <Check size={14} className="text-primary" /> : <Copy size={14} />}
                        <span>{copiedKey === 'masterOutbound' ? (dict.admin.nodes.copied || 'Copied!') : (dict.admin.nodes.copy_button || 'Copy')}</span>
                      </button>
                    </div>
                    <pre className="bg-background p-4 rounded-xl text-xs text-primary overflow-x-auto border border-border font-mono">
                      <code>{JSON.stringify(instructionsData.masterSnippets.outbound, null, 2)}</code>
                    </pre>
                  </div>

                  {/* Master Routing Rule */}
                  <div className="space-y-2">
                    <div className="flex justify-between items-center">
                      <h4 className="text-sm font-semibold text-foreground">
                        {dict.admin.nodes.routing_title || "3. routing.rules section:"}
                      </h4>
                      <button
                        onClick={() => handleCopy(JSON.stringify(instructionsData.masterSnippets.routingRule, null, 2), 'masterRouting')}
                        className="text-xs flex items-center space-x-1 text-muted-foreground hover:text-primary bg-muted px-2.5 py-1 rounded transition-colors"
                      >
                        {copiedKey === 'masterRouting' ? <Check size={14} className="text-primary" /> : <Copy size={14} />}
                        <span>{copiedKey === 'masterRouting' ? (dict.admin.nodes.copied || 'Copied!') : (dict.admin.nodes.copy_button || 'Copy')}</span>
                      </button>
                    </div>
                    <pre className="bg-background p-4 rounded-xl text-xs text-primary overflow-x-auto border border-border font-mono">
                      <code>{JSON.stringify(instructionsData.masterSnippets.routingRule, null, 2)}</code>
                    </pre>
                  </div>
                </div>
              ) : (
                <div className="space-y-4">
                  <div className="flex items-center justify-between">
                    <p className="text-sm text-foreground bg-primary border border-primary rounded-lg p-3 flex-1 mr-3">
                      {dict.admin.nodes.node_desc || "Use this configuration for xray/config.json on Node server:"}
                    </p>
                    <button
                      onClick={() => handleCopy(instructionsData.nodeSnippets.fullConfig, 'nodeConfigFull')}
                      className="text-xs flex items-center space-x-1 text-muted-foreground hover:text-primary bg-muted px-3 py-2 rounded-lg transition-colors shrink-0"
                    >
                      {copiedKey === 'nodeConfigFull' ? <Check size={14} className="text-primary" /> : <Copy size={14} />}
                      <span>{copiedKey === 'nodeConfigFull' ? (dict.admin.nodes.copied || 'Copied!') : 'Copy full config'}</span>
                    </button>
                  </div>

                  {/* API Inbound */}
                  <div className="space-y-2">
                    <div className="flex justify-between items-center">
                      <h4 className="text-sm font-semibold text-foreground">1. inbounds — API (stats socket):</h4>
                      <button
                        onClick={() => handleCopy(JSON.stringify(instructionsData.nodeSnippets.apiInbound, null, 2), 'nodeApiInbound')}
                        className="text-xs flex items-center space-x-1 text-muted-foreground hover:text-primary bg-muted px-2.5 py-1 rounded transition-colors"
                      >
                        {copiedKey === 'nodeApiInbound' ? <Check size={14} className="text-primary" /> : <Copy size={14} />}
                        <span>{copiedKey === 'nodeApiInbound' ? (dict.admin.nodes.copied || 'Copied!') : (dict.admin.nodes.copy_button || 'Copy')}</span>
                      </button>
                    </div>
                    <pre className="bg-background p-4 rounded-xl text-xs text-primary overflow-x-auto border border-border font-mono">
                      <code>{JSON.stringify(instructionsData.nodeSnippets.apiInbound, null, 2)}</code>
                    </pre>
                  </div>

                  {/* VLESS Inbound */}
                  <div className="space-y-2">
                    <div className="flex justify-between items-center">
                      <h4 className="text-sm font-semibold text-foreground">2. inbounds — VLESS REALITY (main):</h4>
                      <button
                        onClick={() => handleCopy(JSON.stringify(instructionsData.nodeSnippets.vlessInbound, null, 2), 'nodeVlessInbound')}
                        className="text-xs flex items-center space-x-1 text-muted-foreground hover:text-primary bg-muted px-2.5 py-1 rounded transition-colors"
                      >
                        {copiedKey === 'nodeVlessInbound' ? <Check size={14} className="text-primary" /> : <Copy size={14} />}
                        <span>{copiedKey === 'nodeVlessInbound' ? (dict.admin.nodes.copied || 'Copied!') : (dict.admin.nodes.copy_button || 'Copy')}</span>
                      </button>
                    </div>
                    <pre className="bg-background p-4 rounded-xl text-xs text-primary overflow-x-auto border border-border font-mono">
                      <code>{JSON.stringify(instructionsData.nodeSnippets.vlessInbound, null, 2)}</code>
                    </pre>
                  </div>

                  {/* Outbounds */}
                  <div className="space-y-2">
                    <div className="flex justify-between items-center">
                      <h4 className="text-sm font-semibold text-foreground">3. outbounds:</h4>
                      <button
                        onClick={() => handleCopy(JSON.stringify(instructionsData.nodeSnippets.outbounds, null, 2), 'nodeOutbounds')}
                        className="text-xs flex items-center space-x-1 text-muted-foreground hover:text-primary bg-muted px-2.5 py-1 rounded transition-colors"
                      >
                        {copiedKey === 'nodeOutbounds' ? <Check size={14} className="text-primary" /> : <Copy size={14} />}
                        <span>{copiedKey === 'nodeOutbounds' ? (dict.admin.nodes.copied || 'Copied!') : (dict.admin.nodes.copy_button || 'Copy')}</span>
                      </button>
                    </div>
                    <pre className="bg-background p-4 rounded-xl text-xs text-primary overflow-x-auto border border-border font-mono">
                      <code>{JSON.stringify(instructionsData.nodeSnippets.outbounds, null, 2)}</code>
                    </pre>
                  </div>

                  {/* Routing */}
                  <div className="space-y-2">
                    <div className="flex justify-between items-center">
                      <h4 className="text-sm font-semibold text-foreground">4. routing:</h4>
                      <button
                        onClick={() => handleCopy(JSON.stringify(instructionsData.nodeSnippets.routing, null, 2), 'nodeRouting')}
                        className="text-xs flex items-center space-x-1 text-muted-foreground hover:text-primary bg-muted px-2.5 py-1 rounded transition-colors"
                      >
                        {copiedKey === 'nodeRouting' ? <Check size={14} className="text-primary" /> : <Copy size={14} />}
                        <span>{copiedKey === 'nodeRouting' ? (dict.admin.nodes.copied || 'Copied!') : (dict.admin.nodes.copy_button || 'Copy')}</span>
                      </button>
                    </div>
                    <pre className="bg-background p-4 rounded-xl text-xs text-primary overflow-x-auto border border-border font-mono">
                      <code>{JSON.stringify(instructionsData.nodeSnippets.routing, null, 2)}</code>
                    </pre>
                  </div>

                  {/* Stats / API / Policy */}
                  <div className="space-y-2">
                    <div className="flex justify-between items-center">
                      <h4 className="text-sm font-semibold text-foreground">5. stats, api, policy:</h4>
                      <button
                        onClick={() => handleCopy(JSON.stringify({ stats: instructionsData.nodeSnippets.stats, api: instructionsData.nodeSnippets.api, policy: instructionsData.nodeSnippets.policy }, null, 2), 'nodeExtras')}
                        className="text-xs flex items-center space-x-1 text-muted-foreground hover:text-primary bg-muted px-2.5 py-1 rounded transition-colors"
                      >
                        {copiedKey === 'nodeExtras' ? <Check size={14} className="text-primary" /> : <Copy size={14} />}
                        <span>{copiedKey === 'nodeExtras' ? (dict.admin.nodes.copied || 'Copied!') : (dict.admin.nodes.copy_button || 'Copy')}</span>
                      </button>
                    </div>
                    <pre className="bg-background p-4 rounded-xl text-xs text-primary overflow-x-auto border border-border font-mono">
                      <code>{JSON.stringify({ stats: instructionsData.nodeSnippets.stats, api: instructionsData.nodeSnippets.api, policy: instructionsData.nodeSnippets.policy }, null, 2)}</code>
                    </pre>
                  </div>
                </div>
              )}
            </div>

            <div className="p-6 border-t border-border flex justify-end bg-card">
              <button
                type="button"
                onClick={closeInstructions}
                className="px-6 py-2 rounded-lg bg-muted hover:bg-secondary text-foreground font-medium transition-colors"
              >
                {dict.admin.nodes.close || "Close"}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
