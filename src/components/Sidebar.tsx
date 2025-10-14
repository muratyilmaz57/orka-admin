import Link from "next/link";
import { FiUsers, FiHome, FiBookOpen } from "react-icons/fi";

export default function Sidebar() {
  return (
    <aside className="w-64 bg-gray-800 text-white min-h-screen p-4 space-y-4">
      <h2 className="text-xl font-bold">Orka Panel</h2>
      <nav className="space-y-2">
        <Link
          href="/dashboard"
          className="flex items-center space-x-2 hover:text-blue-300"
        >
          <FiHome /> <span>Genel Bakış</span>
        </Link>
        <Link
          href="/dashboard/students"
          className="flex items-center space-x-2 hover:text-blue-300"
        >
          <FiUsers /> <span>Öğrenciler</span>
        </Link>
        <Link
          href="/dashboard/customers"
          className="flex items-center space-x-2 hover:text-blue-300"
        >
          <FiBookOpen /> <span>Cari Raporlar</span>
        </Link>
      </nav>
    </aside>
  );
}
