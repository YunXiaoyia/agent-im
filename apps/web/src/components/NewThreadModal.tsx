import { useState } from 'react';
import { useChatStore } from '../store/chatStore';
import { useAuthStore } from '../store/authStore';
import { threadApi } from '../services/api';
import { uniqueUsersById } from '../utils/users';

interface Props {
  onClose: () => void;
  onCreated: () => void;
}

export default function NewThreadModal({ onClose, onCreated }: Props) {
  const [type, setType] = useState<'DIRECT' | 'GROUP'>('DIRECT');
  const [name, setName] = useState('');
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [loading, setLoading] = useState(false);
  const currentUser = useAuthStore((state) => state.user);
  const users = useChatStore((state) => state.users);
  const agents = useChatStore((state) => state.agents);

  const allUsers = uniqueUsersById([...users, ...agents]).filter((user) => user.id !== currentUser?.id);

  const toggleUser = (id: string) => {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    );
  };

  const handleSubmit = async () => {
    if (selectedIds.length === 0) return;
    setLoading(true);
    try {
      await threadApi.create({
        type,
        name: type === 'GROUP' ? name || undefined : undefined,
        memberIds: selectedIds,
      });
      onCreated();
      onClose();
    } catch (err) {
      console.error(err);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="fixed inset-0 bg-black bg-opacity-50 flex items-center justify-center z-50">
      <div className="bg-white rounded-lg shadow-lg w-full max-w-md p-6">
        <h2 className="text-lg font-semibold mb-4">创建新会话</h2>

        <div className="mb-4">
          <label className="block text-sm font-medium text-gray-700 mb-1">会话类型</label>
          <div className="flex gap-4">
            <label className="flex items-center gap-2">
              <input
                type="radio"
                value="DIRECT"
                checked={type === 'DIRECT'}
                onChange={() => setType('DIRECT')}
              />
              <span className="text-sm">私聊</span>
            </label>
            <label className="flex items-center gap-2">
              <input
                type="radio"
                value="GROUP"
                checked={type === 'GROUP'}
                onChange={() => setType('GROUP')}
              />
              <span className="text-sm">群聊</span>
            </label>
          </div>
        </div>

        {type === 'GROUP' && (
          <div className="mb-4">
            <label className="block text-sm font-medium text-gray-700 mb-1">群聊名称</label>
            <input
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              className="w-full px-3 py-2 border border-gray-300 rounded-md focus:outline-none focus:ring-2 focus:ring-blue-500"
              placeholder="输入群聊名称"
            />
          </div>
        )}

        <div className="mb-4">
          <label className="block text-sm font-medium text-gray-700 mb-1">选择成员</label>
          <div className="max-h-48 overflow-y-auto border border-gray-200 rounded-md p-2">
            {allUsers.map((user) => (
              <label key={user.id} className="flex items-center gap-2 py-1 cursor-pointer hover:bg-gray-50">
                <input
                  type="checkbox"
                  checked={selectedIds.includes(user.id)}
                  onChange={() => toggleUser(user.id)}
                />
                <span className="text-sm">
                  {user.nickname || user.username}
                  {user.type === 'AGENT' && (
                    <span className="ml-1 text-xs bg-purple-100 text-purple-700 px-1 rounded">智能体</span>
                  )}
                </span>
              </label>
            ))}
          </div>
        </div>

        <div className="flex justify-end gap-2">
          <button
            onClick={onClose}
            className="px-4 py-2 text-gray-600 hover:bg-gray-100 rounded-md transition-colors"
          >
            取消
          </button>
          <button
            onClick={handleSubmit}
            disabled={selectedIds.length === 0 || loading}
            className="px-4 py-2 bg-blue-600 text-white rounded-md hover:bg-blue-700 disabled:opacity-50 transition-colors"
          >
            {loading ? '创建中...' : '创建'}
          </button>
        </div>
      </div>
    </div>
  );
}
