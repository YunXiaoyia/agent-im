import { useState, useRef, useEffect } from 'react';
import { useChatStore } from '../store/chatStore';
import { sendMessage } from '../services/socket';
import { uniqueUsersById } from '../utils/users';

export default function MessageInput() {
  const [content, setContent] = useState('');
  const [showMention, setShowMention] = useState(false);
  const [mentionQuery, setMentionQuery] = useState('');
  const [mentionIndex, setMentionIndex] = useState(0);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const currentThread = useChatStore((state) => state.currentThread);

  const allMentionables = uniqueUsersById(currentThread?.members.map((member) => member.user) || []);

  const filteredMentions = mentionQuery
    ? allMentionables.filter(
        (u) =>
          u.username.toLowerCase().includes(mentionQuery.toLowerCase()) ||
          (u.nickname && u.nickname.toLowerCase().includes(mentionQuery.toLowerCase()))
      )
    : allMentionables;

  useEffect(() => {
    setMentionIndex(0);
  }, [mentionQuery]);

  // Auto-resize textarea
  useEffect(() => {
    const el = inputRef.current;
    if (el) {
      el.style.height = 'auto';
      el.style.height = Math.min(el.scrollHeight, 120) + 'px';
    }
  }, [content]);

  const handleChange = (e: React.ChangeEvent<HTMLTextAreaElement>) => {
    const value = e.target.value;
    setContent(value);

    const cursorPos = e.target.selectionStart;
    const beforeCursor = value.slice(0, cursorPos);
    const lastAt = beforeCursor.lastIndexOf('@');

    if (lastAt !== -1 && lastAt === beforeCursor.length - 1) {
      setShowMention(true);
      setMentionQuery('');
    } else if (lastAt !== -1 && !beforeCursor.slice(lastAt).includes(' ')) {
      setShowMention(true);
      setMentionQuery(beforeCursor.slice(lastAt + 1));
    } else {
      setShowMention(false);
      setMentionQuery('');
    }
  };

  const insertMention = (user: (typeof allMentionables)[0]) => {
    const cursorPos = inputRef.current?.selectionStart || content.length;
    const beforeCursor = content.slice(0, cursorPos);
    const lastAt = beforeCursor.lastIndexOf('@');
    const before = content.slice(0, lastAt);
    const after = content.slice(cursorPos);
    const newContent = `${before}@${user.username} ${after}`;
    setContent(newContent);
    setShowMention(false);
    setMentionQuery('');
    setTimeout(() => inputRef.current?.focus(), 0);
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (showMention && filteredMentions.length > 0) {
      if (e.key === 'ArrowDown') {
        e.preventDefault();
        setMentionIndex((i) => (i + 1) % filteredMentions.length);
        return;
      }
      if (e.key === 'ArrowUp') {
        e.preventDefault();
        setMentionIndex((i) => (i - 1 + filteredMentions.length) % filteredMentions.length);
        return;
      }
      if (e.key === 'Enter' || e.key === 'Tab') {
        e.preventDefault();
        insertMention(filteredMentions[mentionIndex]);
        return;
      }
      if (e.key === 'Escape') {
        setShowMention(false);
        return;
      }
    }

    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      handleSend();
    }
  };

  const handleSend = () => {
    if (!currentThread || !content.trim()) return;

    const mentionRegex = /@([a-zA-Z0-9_\-\u4e00-\u9fa5]+)/g;
    const mentions: string[] = [];
    let m: RegExpExecArray | null;
    while ((m = mentionRegex.exec(content)) !== null) {
      const user = allMentionables.find((u) => u.username === m![1]);
      if (user) mentions.push(user.id);
    }

    sendMessage(
      currentThread.id,
      content.trim(),
      mentions.length > 0 ? mentions : undefined,
      `${Date.now()}-${Math.random().toString(36).slice(2)}`
    );
    setContent('');
    setShowMention(false);

    // Reset height
    if (inputRef.current) {
      inputRef.current.style.height = 'auto';
    }
  };

  if (!currentThread) return null;

  return (
    <div className="flex-shrink-0 bg-[#f5f6f7] px-5 pb-3 pt-0.5">
      <div className="max-w-4xl mx-auto w-full relative">
        {/* Mention popup */}
        {showMention && filteredMentions.length > 0 && (
          <div
            className="absolute bottom-full left-0 mb-2 w-64 bg-white border border-[#dee0e3] rounded-xl shadow-[0_8px_24px_rgba(31,35,41,0.08)] max-h-48 overflow-y-auto z-20 custom-scrollbar"
            data-testid="mention-popup"
          >
            {filteredMentions.map((user, idx) => (
              <button
                key={user.id}
                onClick={() => insertMention(user)}
                className={`w-full text-left px-4 py-2.5 text-xs hover:bg-[#f2f3f5] transition-colors flex items-center gap-2 cursor-pointer ${
                  idx === mentionIndex ? 'bg-[#e8f3ff] text-[#3370ff]' : 'text-[#1f2329]'
                }`}
              >
                <div className={`w-7 h-7 rounded-full flex items-center justify-center text-white text-[10px] font-bold ${
                  user.type === 'AGENT' ? 'bg-gradient-to-tr from-purple-500 to-indigo-600' : 'bg-[#3370ff]'
                }`}>
                  {user.type === 'AGENT' ? '🤖' : (user.nickname || user.username).charAt(0).toUpperCase()}
                </div>
                <div className="flex-1 min-w-0">
                  <span className="font-semibold block truncate">{user.nickname || user.username}</span>
                  <span className="text-[#646a73] text-[10px] block mt-0.5">@{user.username}</span>
                </div>
                {user.type === 'AGENT' && (
                  <span className="text-[9px] bg-purple-50 text-[#7f3eff] border border-[#7f3eff]/20 px-1.5 py-0.5 rounded-full font-bold">
                    智能体
                  </span>
                )}
              </button>
            ))}
          </div>
        )}

        {/* Lark Style Integrated Input Box Panel */}
        <div className="bg-white border border-[#dee0e3] rounded-2xl shadow-[0_4px_12px_rgba(31,35,41,0.03)] focus-within:shadow-[0_4px_16px_rgba(51,112,255,0.08)] focus-within:border-[#3370ff] transition-premium flex flex-col overflow-hidden">
          {/* Toolbar inside the box */}
          <div className="px-4 pt-1.5 pb-0.5 flex items-center gap-1 border-b border-gray-50 flex-shrink-0">
            <button className="p-1 text-[#646a73] hover:text-[#1f2329] hover:bg-gray-100 rounded-lg transition-colors cursor-pointer" title="表情">
              <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.8} d="M15.182 15.182a4.5 4.5 0 01-6.364 0M21 12a9 9 0 11-18 0 9 9 0 0118 0zM9 9.75h.008v.008H9V9.75zm6 0h.008v.008H15V9.75z" />
              </svg>
            </button>
            <button className="p-1 text-[#646a73] hover:text-[#1f2329] hover:bg-gray-100 rounded-lg transition-colors cursor-pointer" title="图片">
              <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.8} d="M2.25 15.75l5.159-5.159a2.25 2.25 0 013.182 0l5.159 5.159m-1.5-1.5l1.409-1.409a2.25 2.25 0 013.182 0l2.909 2.909M3.75 21h16.5a2.25 2.25 0 002.25-2.25V5.25A2.25 2.25 0 0019.5 3H5.25A2.25 2.25 0 003 5.25v13.5A2.25 2.25 0 005.25 21z" />
              </svg>
            </button>
            <button className="p-1 text-[#646a73] hover:text-[#1f2329] hover:bg-gray-100 rounded-lg transition-colors cursor-pointer" title="文件">
              <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.8} d="M18.375 12.739l-7.693 7.693a4.5 4.5 0 01-6.364-6.364l10.94-10.94A3 3 0 1119.5 7.372L8.552 18.32m.009-.01l-.01.01m5.699-9.941l-7.81 7.81a1.5 1.5 0 002.112 2.13" />
              </svg>
            </button>
          </div>

          {/* Text Input area */}
          <div className="px-4 pb-2.5 pt-1.5 flex items-end gap-3 flex-1">
            <textarea
              ref={inputRef}
              value={content}
              onChange={handleChange}
              onKeyDown={handleKeyDown}
              rows={1}
              data-testid="message-input"
              className="flex-1 border-0 rounded-none resize-none focus:outline-none focus:ring-0 focus:ring-transparent text-xs leading-relaxed max-h-[120px] custom-scrollbar placeholder:text-[#8f959e] py-1 bg-transparent text-[#1f2329]"
              placeholder="输入消息... 使用 @ 提及 user 或智能体"
            />
            <div className="flex items-center gap-3 flex-shrink-0 mb-0.5">
              <span className="text-[10px] text-[#8f959e] font-medium hidden sm:inline">Enter 发送 / Shift+Enter 换行</span>
              <button
                onClick={handleSend}
                data-testid="send-btn"
                disabled={!content.trim()}
                className="px-3.5 py-1.5 bg-[#3370ff] text-white rounded-xl hover:bg-[#4e83ff] active:bg-[#2559df] disabled:opacity-30 disabled:cursor-not-allowed transition-premium text-xs font-bold shadow-[0_2px_4px_rgba(51,112,255,0.12)] active:scale-95 flex items-center gap-1.5 cursor-pointer"
              >
                <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.5} d="M6 12L3.269 3.126A59.768 59.768 0 0121.485 12 59.77 59.77 0 013.27 20.876L5.999 12zm0 0h7.5" />
                </svg>
                发送
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
