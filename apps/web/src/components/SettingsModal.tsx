import { useState } from 'react';
import { userApi } from '../services/api';
import { useAuthStore } from '../store/authStore';
import { useChatStore } from '../store/chatStore';

interface SettingsModalProps {
  onClose: () => void;
}

export default function SettingsModal({ onClose }: SettingsModalProps) {
  const user = useAuthStore((state) => state.user);
  const setUser = useAuthStore((state) => state.setUser);
  const users = useChatStore((state) => state.users);
  const setUsers = useChatStore((state) => state.setUsers);
  const [nickname, setNickname] = useState(user?.nickname || '');
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    setError('');

    if (newPassword || confirmPassword || currentPassword) {
      if (!currentPassword) {
        setError('请输入当前密码');
        return;
      }

      if (newPassword.length < 6) {
        setError('新密码至少 6 位');
        return;
      }

      if (newPassword !== confirmPassword) {
        setError('两次输入的新密码不一致');
        return;
      }
    }

    setSaving(true);
    try {
      const payload: { nickname?: string; currentPassword?: string; newPassword?: string } = {
        nickname,
      };
      if (newPassword) {
        payload.currentPassword = currentPassword;
        payload.newPassword = newPassword;
      }

      const res = await userApi.updateMe(payload);
      const updatedUser = res.data.user;
      setUser(updatedUser);
      setUsers(users.map((item) => (item.id === updatedUser.id ? { ...item, ...updatedUser } : item)));
      onClose();
    } catch (err: any) {
      setError(err.response?.data?.error || '保存失败');
    } finally {
      setSaving(false);
    }
  };

  if (!user) {
    return null;
  }

  return (
    <div className="fixed inset-0 bg-[#1f2329]/60 backdrop-blur-sm flex items-center justify-center z-50 transition-opacity duration-300">
      <div className="bg-white rounded-2xl shadow-[0_8px_30px_rgb(29,33,41,0.08)] w-full max-w-md p-6 border border-[#dee0e3]/80 transform scale-100 transition-all duration-300 animate-scale-up">
        <div className="flex items-center justify-between mb-5">
          <h2 className="text-[#1f2329] text-base font-bold flex items-center gap-2">
            <svg className="w-5 h-5 text-[#3370ff]" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M10.325 4.317c.426-1.756 2.924-1.756 3.35 0a1.724 1.724 0 002.573 1.066c1.543-.94 3.31.826 2.37 2.37a1.724 1.724 0 001.065 2.572c1.756.426 1.756 2.924 0 3.35a1.724 1.724 0 00-1.066 2.573c.94 1.543-.826 3.31-2.37 2.37a1.724 1.724 0 00-2.572 1.065c-.426 1.756-2.924 1.756-3.35 0a1.724 1.724 0 00-2.573-1.066c-1.543.94-3.31-.826-2.37-2.37a1.724 1.724 0 00-1.065-2.572c-1.756-.426-1.756-2.924 0-3.35a1.724 1.724 0 001.066-2.573c-.94-1.543.826-3.31 2.37-2.37.996.608 2.296.07 2.572-1.065z" />
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 12a3 3 0 11-6 0 3 3 0 016 0z" />
            </svg>
            个人设置
          </h2>
          <button
            onClick={onClose}
            className="h-8 w-8 rounded-lg text-[#646a73] hover:bg-[#f2f3f5] hover:text-[#1f2329] flex items-center justify-center transition-colors cursor-pointer"
            aria-label="关闭设置"
            type="button"
          >
            <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.2} d="M6 18L18 6M6 6l12 12" />
            </svg>
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label className="block text-xs font-semibold text-[#646a73] mb-1.5">用户名</label>
            <input
              value={user.username}
              disabled
              className="w-full px-3 py-2 text-xs border border-[#dee0e3] rounded-xl bg-[#f5f6f7] text-[#8f959e] focus:outline-none"
            />
          </div>

          <div>
            <label className="block text-xs font-semibold text-[#646a73] mb-1.5">昵称</label>
            <input
              value={nickname}
              onChange={(event) => setNickname(event.target.value)}
              className="w-full px-3 py-2.5 text-xs border border-[#dee0e3] rounded-xl focus:outline-none focus:border-[#3370ff] focus:ring-2 focus:ring-[#3370ff]/20 transition-all placeholder-[#c5c7ca]"
              placeholder="未设置"
            />
          </div>

          <div className="pt-3.5 border-t border-gray-100">
            <div className="text-xs font-semibold text-[#646a73] mb-3">修改密码</div>
            <div className="space-y-3">
              <input
                type="password"
                value={currentPassword}
                onChange={(event) => setCurrentPassword(event.target.value)}
                className="w-full px-3 py-2.5 text-xs border border-[#dee0e3] rounded-xl focus:outline-none focus:border-[#3370ff] focus:ring-2 focus:ring-[#3370ff]/20 transition-all placeholder-[#c5c7ca]"
                placeholder="当前密码"
              />
              <input
                type="password"
                value={newPassword}
                onChange={(event) => setNewPassword(event.target.value)}
                className="w-full px-3 py-2.5 text-xs border border-[#dee0e3] rounded-xl focus:outline-none focus:border-[#3370ff] focus:ring-2 focus:ring-[#3370ff]/20 transition-all placeholder-[#c5c7ca]"
                placeholder="新密码"
              />
              <input
                type="password"
                value={confirmPassword}
                onChange={(event) => setConfirmPassword(event.target.value)}
                className="w-full px-3 py-2.5 text-xs border border-[#dee0e3] rounded-xl focus:outline-none focus:border-[#3370ff] focus:ring-2 focus:ring-[#3370ff]/20 transition-all placeholder-[#c5c7ca]"
                placeholder="确认新密码"
              />
            </div>
          </div>

          {error && (
            <div className="text-xs text-red-600 bg-red-50/80 border border-red-100 px-3.5 py-2.5 rounded-xl font-medium">
              {error}
            </div>
          )}

          <div className="flex items-center justify-end gap-2.5 pt-2">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 border border-[#dee0e3] text-[#646a73] hover:bg-[#f2f3f5] rounded-xl text-xs font-semibold transition-all cursor-pointer active:scale-95"
            >
              取消
            </button>
            <button
              type="submit"
              disabled={saving}
              className="px-4 py-2 bg-[#3370ff] text-white hover:bg-[#4e83ff] disabled:opacity-50 rounded-xl text-xs font-semibold transition-all cursor-pointer shadow-[0_2px_6px_rgba(51,112,255,0.15)] active:scale-95"
            >
              {saving ? '保存中...' : '保存'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
