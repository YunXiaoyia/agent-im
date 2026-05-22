import { useEffect, useMemo, useState } from 'react';
import { artifactApi } from '../services/api';
import type { Artifact, ArtifactDeployment, ArtifactSummary, ArtifactVersion } from '../store/chatStore';

interface ArtifactPanelProps {
  artifact: ArtifactSummary;
  onClose: () => void;
  onUpdated?: (artifact: Artifact) => void;
}

function kindLabel(kind: ArtifactSummary['kind']) {
  switch (kind) {
    case 'WEB':
      return '网页';
    case 'DOCUMENT':
      return '文档';
    case 'CODE':
      return '代码';
    default:
      return '产物';
  }
}

function formatTime(iso: string) {
  const date = new Date(iso);
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')} ${String(
    date.getHours()
  ).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`;
}

function deploymentLabel(status: string) {
  switch (status) {
    case 'PENDING':
      return '等待中';
    case 'RUNNING':
      return '部署中';
    case 'SUCCEEDED':
      return '已发布';
    case 'FAILED':
      return '失败';
    case 'ROLLED_BACK':
      return '已回滚';
    default:
      return status;
  }
}

function deploymentBadgeClass(status: string) {
  switch (status) {
    case 'SUCCEEDED':
      return 'bg-emerald-50 text-emerald-700 border-emerald-200';
    case 'FAILED':
      return 'bg-red-50 text-red-700 border-red-200';
    case 'RUNNING':
      return 'bg-blue-50 text-blue-700 border-blue-200';
    default:
      return 'bg-gray-50 text-gray-600 border-gray-200';
  }
}

function parseCodeFiles(content: string): Array<{ path: string; language?: string; content: string }> {
  try {
    const parsed = JSON.parse(content);
    if (parsed && Array.isArray(parsed.files)) {
      return parsed.files
        .filter((file: any) => typeof file?.path === 'string' && typeof file?.content === 'string')
        .map((file: any) => ({
          path: file.path,
          language: typeof file.language === 'string' ? file.language : undefined,
          content: file.content,
        }));
    }
  } catch {
    return [];
  }

  return [];
}

function renderMarkdown(content: string) {
  return content.split('\n').map((line, index) => {
    if (line.startsWith('# ')) {
      return (
        <h1 key={index} className="text-2xl font-bold text-gray-900 mb-3">
          {line.slice(2)}
        </h1>
      );
    }
    if (line.startsWith('## ')) {
      return (
        <h2 key={index} className="text-lg font-semibold text-gray-900 mt-4 mb-2">
          {line.slice(3)}
        </h2>
      );
    }
    if (line.startsWith('- ')) {
      return (
        <li key={index} className="ml-5 list-disc text-gray-700 leading-7">
          {line.slice(2)}
        </li>
      );
    }
    if (!line.trim()) {
      return <div key={index} className="h-3" />;
    }
    return (
      <p key={index} className="text-gray-700 leading-7">
        {line}
      </p>
    );
  });
}

function PreviewPane({ artifact, version }: { artifact: ArtifactSummary; version: ArtifactVersion }) {
  const codeFiles = useMemo(() => parseCodeFiles(version.content), [version.content]);

  if (artifact.kind === 'WEB') {
    return (
      <iframe
        title={artifact.title}
        sandbox="allow-scripts"
        srcDoc={version.content}
        className="w-full h-full bg-white border-0"
      />
    );
  }

  if (artifact.kind === 'DOCUMENT') {
    return <div className="h-full overflow-auto bg-white p-6 text-sm">{renderMarkdown(version.content)}</div>;
  }

  if (codeFiles.length > 0) {
    return (
      <div className="h-full grid grid-cols-[220px_1fr] bg-[#111827] text-gray-100">
        <div className="border-r border-white/10 bg-[#0f172a] p-3 overflow-auto">
          <div className="text-[11px] uppercase tracking-wide text-gray-400 mb-2">文件树</div>
          {codeFiles.map((file) => (
            <div key={file.path} className="px-2 py-1.5 rounded text-xs text-gray-200 bg-white/5 mb-1 break-all">
              {file.path}
            </div>
          ))}
        </div>
        <div className="overflow-auto p-4">
          {codeFiles.map((file) => (
            <section key={file.path} className="mb-5">
              <div className="flex items-center justify-between text-xs text-gray-400 mb-2">
                <span>{file.path}</span>
                {file.language && <span>{file.language}</span>}
              </div>
              <pre className="text-xs leading-5 whitespace-pre-wrap font-mono bg-black/20 rounded p-3 overflow-x-auto">
                {file.content}
              </pre>
            </section>
          ))}
        </div>
      </div>
    );
  }

  return (
    <pre className="h-full overflow-auto bg-[#111827] text-gray-100 text-xs leading-5 p-4 whitespace-pre-wrap">
      {version.content}
    </pre>
  );
}

export default function ArtifactPanel({ artifact, onClose, onUpdated }: ArtifactPanelProps) {
  const [detail, setDetail] = useState<Artifact | null>(null);
  const [selectedVersionId, setSelectedVersionId] = useState(artifact.latestVersion.id);
  const [draft, setDraft] = useState(artifact.latestVersion.content);
  const [title, setTitle] = useState(artifact.title);
  const [mode, setMode] = useState<'preview' | 'edit'>('preview');
  const [saving, setSaving] = useState(false);
  const [deploying, setDeploying] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    setError(null);
    artifactApi
      .get(artifact.threadId, artifact.id)
      .then((res) => {
        if (!active) return;
        const next = res.data.artifact as Artifact;
        setDetail(next);
        setSelectedVersionId(next.latestVersion.id);
        setDraft(next.latestVersion.content);
        setTitle(next.title);
      })
      .catch((err) => {
        if (active) {
          setError(err.response?.data?.error || '产物加载失败');
        }
      });

    return () => {
      active = false;
    };
  }, [artifact.id, artifact.threadId]);

  const currentArtifact = detail || ({
    ...artifact,
    versions: [artifact.latestVersion],
    deployments: [],
  } as Artifact);
  const selectedVersion =
    currentArtifact.versions.find((version) => version.id === selectedVersionId) || currentArtifact.latestVersion;

  const handleVersionChange = (versionId: string) => {
    const nextVersion = currentArtifact.versions.find((version) => version.id === versionId);
    if (!nextVersion) return;
    setSelectedVersionId(versionId);
    setDraft(nextVersion.content);
    setTitle(nextVersion.title);
    setMode('preview');
  };

  const handleSave = async () => {
    if (!draft.trim()) {
      setError('产物内容不能为空');
      return;
    }

    setSaving(true);
    setError(null);
    try {
      const res = await artifactApi.createVersion(artifact.threadId, artifact.id, {
        title,
        content: draft,
        contentType: selectedVersion.contentType,
        metadata: selectedVersion.metadata,
      });
      const next = res.data.artifact as Artifact;
      setDetail(next);
      setSelectedVersionId(next.latestVersion.id);
      setDraft(next.latestVersion.content);
      setTitle(next.title);
      setMode('preview');
      onUpdated?.(next);
    } catch (err: any) {
      setError(err.response?.data?.error || '保存失败');
    } finally {
      setSaving(false);
    }
  };

  const handleDeploy = async () => {
    setDeploying(true);
    setError(null);
    try {
      const res = await artifactApi.deploy(artifact.threadId, artifact.id, {
        versionId: selectedVersion.id,
        metadata: { source: 'artifact-panel' },
      });
      const next = res.data.artifact as Artifact;
      setDetail(next);
      onUpdated?.(next);
    } catch (err: any) {
      setError(err.response?.data?.error || '部署失败');
    } finally {
      setDeploying(false);
    }
  };

  const deploymentsForSelectedVersion = currentArtifact.deployments.filter(
    (deployment) => deployment.versionId === selectedVersion.id
  );

  return (
    <aside className="w-[480px] max-w-[42vw] h-full bg-white border-l border-gray-200 flex flex-col shadow-xl">
      <div className="px-4 py-3 border-b border-gray-200 flex items-center justify-between gap-3">
        <div className="min-w-0">
          <div className="text-xs text-gray-500 mb-0.5">{kindLabel(currentArtifact.kind)}产物</div>
          <h3 className="font-semibold text-gray-900 truncate">{currentArtifact.title}</h3>
        </div>
        <button
          type="button"
          onClick={onClose}
          className="w-8 h-8 rounded-md text-gray-500 hover:bg-gray-100 hover:text-gray-800 flex items-center justify-center"
          aria-label="关闭产物面板"
        >
          ×
        </button>
      </div>

      <div className="px-4 py-3 border-b border-gray-100 flex items-center gap-2">
        <button
          type="button"
          onClick={() => setMode('preview')}
          className={`px-3 py-1.5 rounded-md text-sm ${mode === 'preview' ? 'bg-blue-600 text-white' : 'bg-gray-100 text-gray-600 hover:bg-gray-200'}`}
        >
          预览
        </button>
        <button
          type="button"
          onClick={() => setMode('edit')}
          className={`px-3 py-1.5 rounded-md text-sm ${mode === 'edit' ? 'bg-blue-600 text-white' : 'bg-gray-100 text-gray-600 hover:bg-gray-200'}`}
        >
          编辑
        </button>
        <button
          type="button"
          onClick={handleDeploy}
          disabled={deploying}
          className="px-3 py-1.5 rounded-md text-sm bg-emerald-600 text-white hover:bg-emerald-700 disabled:opacity-50"
        >
          {deploying ? '部署中' : '部署'}
        </button>
        <select
          value={selectedVersion.id}
          onChange={(event) => handleVersionChange(event.target.value)}
          className="ml-auto text-sm border border-gray-200 rounded-md px-2 py-1.5 bg-white"
        >
          {currentArtifact.versions.map((version) => (
            <option key={version.id} value={version.id}>
              v{version.version} · {formatTime(version.createdAt)}
            </option>
          ))}
        </select>
      </div>

      <div className="px-4 py-3 border-b border-gray-100 bg-white">
        <div className="flex items-center justify-between mb-2">
          <div className="text-xs font-medium text-gray-500">发布状态</div>
          <div className="text-xs text-gray-400">当前版本 v{selectedVersion.version}</div>
        </div>
        {deploymentsForSelectedVersion.length === 0 ? (
          <div className="text-xs text-gray-500">当前版本尚未部署</div>
        ) : (
          <div className="space-y-2">
            {deploymentsForSelectedVersion.slice(0, 3).map((deployment: ArtifactDeployment) => (
              <div key={deployment.id} className="rounded-md border border-gray-200 p-2 text-xs">
                <div className="flex items-center justify-between gap-2 mb-1">
                  <span
                    className={`px-2 py-0.5 rounded-full border ${deploymentBadgeClass(deployment.status)}`}
                  >
                    {deploymentLabel(deployment.status)}
                  </span>
                  <span className="text-gray-400">{formatTime(deployment.updatedAt)}</span>
                </div>
                {deployment.status === 'SUCCEEDED' && (
                  <div className="space-y-1 break-all">
                    {deployment.previewUrl && (
                      <a href={deployment.previewUrl} target="_blank" rel="noreferrer" className="block text-blue-600 hover:underline">
                        预览地址：{deployment.previewUrl}
                      </a>
                    )}
                    {deployment.publishedUrl && (
                      <a href={deployment.publishedUrl} target="_blank" rel="noreferrer" className="block text-blue-600 hover:underline">
                        发布地址：{deployment.publishedUrl}
                      </a>
                    )}
                  </div>
                )}
                {deployment.status === 'FAILED' && deployment.errorMessage && (
                  <div className="text-red-600 break-words">{deployment.errorMessage}</div>
                )}
              </div>
            ))}
          </div>
        )}
      </div>

      {error && <div className="px-4 py-2 text-sm text-red-600 bg-red-50 border-b border-red-100">{error}</div>}

      <div className="flex-1 min-h-0 bg-gray-50">
        {mode === 'preview' ? (
          <PreviewPane artifact={currentArtifact} version={selectedVersion} />
        ) : (
          <div className="h-full flex flex-col p-4 gap-3">
            <input
              value={title}
              onChange={(event) => setTitle(event.target.value)}
              className="w-full border border-gray-200 rounded-md px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
            />
            <textarea
              value={draft}
              onChange={(event) => setDraft(event.target.value)}
              className="flex-1 min-h-0 w-full border border-gray-200 rounded-md px-3 py-2 text-sm font-mono leading-5 focus:outline-none focus:ring-2 focus:ring-blue-500 resize-none"
            />
            <div className="flex items-center justify-between text-xs text-gray-500">
              <span>保存后创建新版本，原始消息保持不变</span>
              <button
                type="button"
                onClick={handleSave}
                disabled={saving}
                className="px-3 py-1.5 rounded-md bg-blue-600 text-white text-sm disabled:opacity-50 hover:bg-blue-700"
              >
                {saving ? '保存中' : '保存版本'}
              </button>
            </div>
          </div>
        )}
      </div>
    </aside>
  );
}
