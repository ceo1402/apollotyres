"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import Image from "next/image";

export default function LoginPage() {
  const router = useRouter();
  const [userId, setUserId] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");
    setLoading(true);

    // Hardcoded credentials check
    if (userId === "BU4Apollo" && password === "BU4Admin@123") {
      // Store auth state
      sessionStorage.setItem("apollo_auth", "true");
      sessionStorage.setItem("apollo_user", userId);
      router.push("/dashboard");
    } else {
      setError("Invalid credentials. Please try again.");
    }
    setLoading(false);
  };

  const features = [
    {
      icon: (
        <svg className="w-6 h-6" fill="none" stroke="currentColor" viewBox="0 0 24 24">
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 12a3 3 0 11-6 0 3 3 0 016 0z" />
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M2.458 12C3.732 7.943 7.523 5 12 5c4.478 0 8.268 2.943 9.542 7-1.274 4.057-5.064 7-9.542 7-4.477 0-8.268-2.943-9.542-7z" />
        </svg>
      ),
      title: "Real-time Vision Inspection",
      desc: "AI-powered detection of color dot stamp defects during robotic arm application"
    },
    {
      icon: (
        <svg className="w-6 h-6" fill="none" stroke="currentColor" viewBox="0 0 24 24">
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 19v-6a2 2 0 00-2-2H5a2 2 0 00-2 2v6a2 2 0 002 2h2a2 2 0 002-2zm0 0V9a2 2 0 012-2h2a2 2 0 012 2v10m-6 0a2 2 0 002 2h2a2 2 0 002-2m0 0V5a2 2 0 012-2h2a2 2 0 012 2v14a2 2 0 01-2 2h-2a2 2 0 01-2-2z" />
        </svg>
      ),
      title: "PLC Integration",
      desc: "Seamless augmentation with existing production line controllers for automated alerts"
    },
    {
      icon: (
        <svg className="w-6 h-6" fill="none" stroke="currentColor" viewBox="0 0 24 24">
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M13 10V3L4 14h7v7l9-11h-7z" />
        </svg>
      ),
      title: "Proactive Defect Tracking",
      desc: "ML models detect blemishes & imperfections before they reach quality gates"
    },
    {
      icon: (
        <svg className="w-6 h-6" fill="none" stroke="currentColor" viewBox="0 0 24 24">
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 17v-2m3 2v-4m3 4v-6m2 10H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z" />
        </svg>
      ),
      title: "Analytics Dashboard",
      desc: "Real-time metrics, trend analysis, and comprehensive defect reporting"
    }
  ];

  return (
    <div className="min-h-screen bg-[#0a0a0a] flex">
      {/* Left Panel - Branding */}
      <div className="hidden lg:flex lg:w-1/2 relative overflow-hidden">
        {/* Background Pattern */}
        <div className="absolute inset-0 bg-gradient-to-br from-[#1a1a1a] to-[#0a0a0a]">
          <div className="absolute inset-0 opacity-10">
            <svg className="w-full h-full" viewBox="0 0 100 100" preserveAspectRatio="none">
              <defs>
                <pattern id="grid" width="10" height="10" patternUnits="userSpaceOnUse">
                  <path d="M 10 0 L 0 0 0 10" fill="none" stroke="#e31837" strokeWidth="0.5"/>
                </pattern>
              </defs>
              <rect width="100" height="100" fill="url(#grid)" />
            </svg>
          </div>
        </div>
        
        {/* Content */}
        <div className="relative z-10 flex flex-col justify-center px-12 xl:px-20">
          {/* Apollo Logo */}
          <div className="mb-12">
            <Image
              src="/apollo-logo.png"
              alt="Apollo Tyres"
              width={280}
              height={80}
              className="mb-4"
              priority
            />
          </div>

          <h2 className="text-3xl xl:text-4xl font-bold gradient-text mb-4">
            Vision QC System
          </h2>
          <p className="text-gray-400 text-lg mb-10 max-w-md">
            AI-ML powered real-time tyre mark monitoring & defect detection system
          </p>

          {/* Features */}
          <div className="space-y-6">
            {features.map((feature, idx) => (
              <div key={idx} className="flex items-start gap-4 group">
                <div className="icon-container relative w-14 h-14 rounded-xl bg-gradient-to-br from-[#e31837]/20 via-[#e31837]/10 to-transparent border border-[#e31837]/30 flex items-center justify-center text-[#e31837] group-hover:from-[#e31837]/30 group-hover:via-[#e31837]/15 group-hover:border-[#e31837]/50 group-hover:scale-110 transition-all duration-300 shadow-lg shadow-[#e31837]/20 backdrop-blur-sm">
                  <div className="absolute inset-0 rounded-xl bg-gradient-to-t from-[#e31837]/10 to-transparent opacity-50" />
                  <div className="relative z-10 group-hover:icon-glow transition-all">{feature.icon}</div>
                </div>
                <div className="pt-1">
                  <h3 className="text-white font-semibold mb-1 group-hover:text-[#e31837] transition-colors">{feature.title}</h3>
                  <p className="text-gray-500 text-sm leading-relaxed">{feature.desc}</p>
                </div>
              </div>
            ))}
          </div>
        </div>

        {/* Decorative Elements */}
        <div className="absolute bottom-0 right-0 w-96 h-96 bg-[#e31837]/5 rounded-full blur-3xl" />
        <div className="absolute top-20 right-20 w-64 h-64 bg-[#e31837]/3 rounded-full blur-2xl" />
      </div>

      {/* Right Panel - Login Form */}
      <div className="w-full lg:w-1/2 flex items-center justify-center p-8">
        <div className="w-full max-w-md">
          {/* Mobile Logo */}
          <div className="lg:hidden mb-10 flex justify-center">
            <Image
              src="/apollo-logo.png"
              alt="Apollo Tyres"
              width={200}
              height={60}
              priority
            />
          </div>

          <div className="glass-card rounded-2xl p-8 xl:p-10">
            {/* Logo above login form */}
            <div className="hidden lg:flex justify-center mb-8">
              <Image
                src="/apollo-logo.png"
                alt="Apollo Tyres"
                width={180}
                height={50}
                priority
              />
            </div>

            <div className="mb-8">
              <h2 className="text-2xl font-bold text-white mb-2">Welcome Back</h2>
              <p className="text-gray-400">Sign in to access the Vision QC Dashboard</p>
            </div>

            <form onSubmit={handleLogin} className="space-y-6">
              <div>
                <label className="block text-sm font-medium text-gray-300 mb-2">
                  User ID
                </label>
                <input
                  type="text"
                  value={userId}
                  onChange={(e) => setUserId(e.target.value)}
                  className="w-full px-4 py-3 bg-[#1a1a1a] border border-gray-700 rounded-xl text-white placeholder-gray-500 focus:outline-none focus:border-[#e31837] focus:ring-1 focus:ring-[#e31837] transition-colors"
                  placeholder="Enter your User ID"
                  required
                />
              </div>

              <div>
                <label className="block text-sm font-medium text-gray-300 mb-2">
                  Password
                </label>
                <input
                  type="password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  className="w-full px-4 py-3 bg-[#1a1a1a] border border-gray-700 rounded-xl text-white placeholder-gray-500 focus:outline-none focus:border-[#e31837] focus:ring-1 focus:ring-[#e31837] transition-colors"
                  placeholder="Enter your password"
                  required
                />
              </div>

              {error && (
                <div className="p-3 bg-red-500/10 border border-red-500/20 rounded-lg">
                  <p className="text-red-400 text-sm">{error}</p>
                </div>
              )}

              <button
                type="submit"
                disabled={loading}
                className="w-full py-3 px-4 btn-apollo rounded-xl text-white font-semibold disabled:opacity-50 disabled:cursor-not-allowed"
              >
                {loading ? (
                  <span className="flex items-center justify-center gap-2">
                    <svg className="animate-spin h-5 w-5" viewBox="0 0 24 24">
                      <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" fill="none" />
                      <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z" />
                    </svg>
                    Signing in...
                  </span>
                ) : (
                  "Sign In"
                )}
              </button>
            </form>

            <div className="mt-8 pt-6 border-t border-gray-800">
              <p className="text-center text-gray-500 text-sm">
                Authorized personnel only. All access is logged.
              </p>
            </div>
          </div>

          <p className="text-center text-gray-600 text-sm mt-6">
            © 2025 Apollo Tyres Ltd. All rights reserved.
          </p>
        </div>
      </div>
    </div>
  );
}
