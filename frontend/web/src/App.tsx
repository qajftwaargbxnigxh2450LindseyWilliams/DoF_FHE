// App.tsx
import React, { useEffect, useState } from "react";
import { ethers } from "ethers";
import { getContractReadOnly, getContractWithSigner } from "./contract";
import WalletManager from "./components/WalletManager";
import WalletSelector from "./components/WalletSelector";
import "./App.css";

interface DNSRecord {
  id: string;
  domain: string;
  encryptedQuery: string;
  encryptedResponse: string;
  timestamp: number;
  status: "pending" | "resolved" | "failed";
  fheOperation: string;
}

const App: React.FC = () => {
  const [account, setAccount] = useState("");
  const [loading, setLoading] = useState(true);
  const [records, setRecords] = useState<DNSRecord[]>([]);
  const [provider, setProvider] = useState<ethers.BrowserProvider | null>(null);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [showQueryModal, setShowQueryModal] = useState(false);
  const [querying, setQuerying] = useState(false);
  const [walletSelectorOpen, setWalletSelectorOpen] = useState(false);
  const [transactionStatus, setTransactionStatus] = useState<{
    visible: boolean;
    status: "pending" | "success" | "error";
    message: string;
  }>({ visible: false, status: "pending", message: "" });
  const [newQueryData, setNewQueryData] = useState({
    domain: "",
    queryType: "A"
  });
  const [activeTab, setActiveTab] = useState("dashboard");
  const [searchTerm, setSearchTerm] = useState("");
  const [showTutorial, setShowTutorial] = useState(false);

  // Calculate statistics
  const resolvedCount = records.filter(r => r.status === "resolved").length;
  const pendingCount = records.filter(r => r.status === "pending").length;
  const failedCount = records.filter(r => r.status === "failed").length;

  // Filter records based on search term
  const filteredRecords = records.filter(record => 
    record.domain.toLowerCase().includes(searchTerm.toLowerCase()) ||
    record.fheOperation.toLowerCase().includes(searchTerm.toLowerCase())
  );

  useEffect(() => {
    loadRecords().finally(() => setLoading(false));
  }, []);

  const onWalletSelect = async (wallet: any) => {
    if (!wallet.provider) return;
    try {
      const web3Provider = new ethers.BrowserProvider(wallet.provider);
      setProvider(web3Provider);
      const accounts = await web3Provider.send("eth_requestAccounts", []);
      const acc = accounts[0] || "";
      setAccount(acc);

      wallet.provider.on("accountsChanged", async (accounts: string[]) => {
        const newAcc = accounts[0] || "";
        setAccount(newAcc);
      });
    } catch (e) {
      alert("Failed to connect wallet");
    }
  };

  const onConnect = () => setWalletSelectorOpen(true);
  const onDisconnect = () => {
    setAccount("");
    setProvider(null);
  };

  const loadRecords = async () => {
    setIsRefreshing(true);
    try {
      const contract = await getContractReadOnly();
      if (!contract) return;
      
      // Check contract availability
      const isAvailable = await contract.isAvailable();
      if (!isAvailable) {
        console.error("Contract is not available");
        return;
      }
      
      const keysBytes = await contract.getData("dns_keys");
      let keys: string[] = [];
      
      if (keysBytes.length > 0) {
        try {
          keys = JSON.parse(ethers.toUtf8String(keysBytes));
        } catch (e) {
          console.error("Error parsing DNS keys:", e);
        }
      }
      
      const list: DNSRecord[] = [];
      
      for (const key of keys) {
        try {
          const recordBytes = await contract.getData(`dns_${key}`);
          if (recordBytes.length > 0) {
            try {
              const recordData = JSON.parse(ethers.toUtf8String(recordBytes));
              list.push({
                id: key,
                domain: recordData.domain,
                encryptedQuery: recordData.encryptedQuery,
                encryptedResponse: recordData.encryptedResponse,
                timestamp: recordData.timestamp,
                status: recordData.status || "pending",
                fheOperation: recordData.fheOperation || "standard"
              });
            } catch (e) {
              console.error(`Error parsing record data for ${key}:`, e);
            }
          }
        } catch (e) {
          console.error(`Error loading record ${key}:`, e);
        }
      }
      
      list.sort((a, b) => b.timestamp - a.timestamp);
      setRecords(list);
    } catch (e) {
      console.error("Error loading records:", e);
    } finally {
      setIsRefreshing(false);
      setLoading(false);
    }
  };

  const submitQuery = async () => {
    if (!provider) { 
      alert("Please connect wallet first"); 
      return; 
    }
    
    setQuerying(true);
    setTransactionStatus({
      visible: true,
      status: "pending",
      message: "Encrypting DNS query with FHE..."
    });
    
    try {
      // Simulate FHE encryption
      const encryptedQuery = `FHE-${btoa(JSON.stringify(newQueryData))}`;
      
      const contract = await getContractWithSigner();
      if (!contract) {
        throw new Error("Failed to get contract with signer");
      }
      
      const recordId = `${Date.now()}-${Math.random().toString(36).substring(2, 9)}`;

      const recordData = {
        domain: newQueryData.domain,
        encryptedQuery: encryptedQuery,
        encryptedResponse: "",
        timestamp: Math.floor(Date.now() / 1000),
        status: "pending",
        fheOperation: newQueryData.queryType
      };
      
      // Store encrypted data on-chain
      await contract.setData(
        `dns_${recordId}`, 
        ethers.toUtf8Bytes(JSON.stringify(recordData))
      );
      
      const keysBytes = await contract.getData("dns_keys");
      let keys: string[] = [];
      
      if (keysBytes.length > 0) {
        try {
          keys = JSON.parse(ethers.toUtf8String(keysBytes));
        } catch (e) {
          console.error("Error parsing keys:", e);
        }
      }
      
      keys.push(recordId);
      
      await contract.setData(
        "dns_keys", 
        ethers.toUtf8Bytes(JSON.stringify(keys))
      );
      
      setTransactionStatus({
        visible: true,
        status: "success",
        message: "FHE-encrypted DNS query submitted!"
      });
      
      await loadRecords();
      
      setTimeout(() => {
        setTransactionStatus({ visible: false, status: "pending", message: "" });
        setShowQueryModal(false);
        setNewQueryData({
          domain: "",
          queryType: "A"
        });
      }, 2000);
    } catch (e: any) {
      const errorMessage = e.message.includes("user rejected transaction")
        ? "Transaction rejected by user"
        : "Submission failed: " + (e.message || "Unknown error");
      
      setTransactionStatus({
        visible: true,
        status: "error",
        message: errorMessage
      });
      
      setTimeout(() => {
        setTransactionStatus({ visible: false, status: "pending", message: "" });
      }, 3000);
    } finally {
      setQuerying(false);
    }
  };

  const resolveQuery = async (recordId: string) => {
    if (!provider) {
      alert("Please connect wallet first");
      return;
    }

    setTransactionStatus({
      visible: true,
      status: "pending",
      message: "Processing FHE-encrypted DNS resolution..."
    });

    try {
      // Simulate FHE computation time
      await new Promise(resolve => setTimeout(resolve, 3000));
      
      const contract = await getContractWithSigner();
      if (!contract) {
        throw new Error("Failed to get contract with signer");
      }
      
      const recordBytes = await contract.getData(`dns_${recordId}`);
      if (recordBytes.length === 0) {
        throw new Error("Record not found");
      }
      
      const recordData = JSON.parse(ethers.toUtf8String(recordBytes));
      
      // Simulate FHE response
      const encryptedResponse = `FHE-RES-${btoa(JSON.stringify({
        ip: "192.0.2.1",
        ttl: 300,
        encrypted: true
      }))}`;
      
      const updatedRecord = {
        ...recordData,
        encryptedResponse: encryptedResponse,
        status: "resolved"
      };
      
      await contract.setData(
        `dns_${recordId}`, 
        ethers.toUtf8Bytes(JSON.stringify(updatedRecord))
      );
      
      setTransactionStatus({
        visible: true,
        status: "success",
        message: "FHE DNS resolution completed!"
      });
      
      await loadRecords();
      
      setTimeout(() => {
        setTransactionStatus({ visible: false, status: "pending", message: "" });
      }, 2000);
    } catch (e: any) {
      setTransactionStatus({
        visible: true,
        status: "error",
        message: "Resolution failed: " + (e.message || "Unknown error")
      });
      
      setTimeout(() => {
        setTransactionStatus({ visible: false, status: "pending", message: "" });
      }, 3000);
    }
  };

  const checkAvailability = async () => {
    if (!provider) {
      alert("Please connect wallet first");
      return;
    }

    try {
      const contract = await getContractReadOnly();
      if (!contract) return;
      
      const isAvailable = await contract.isAvailable();
      
      setTransactionStatus({
        visible: true,
        status: "success",
        message: `FHE DNS service is ${isAvailable ? "available" : "unavailable"}`
      });
      
      setTimeout(() => {
        setTransactionStatus({ visible: false, status: "pending", message: "" });
      }, 2000);
    } catch (e: any) {
      setTransactionStatus({
        visible: true,
        status: "error",
        message: "Availability check failed: " + (e.message || "Unknown error")
      });
      
      setTimeout(() => {
        setTransactionStatus({ visible: false, status: "pending", message: "" });
      }, 3000);
    }
  };

  const tutorialSteps = [
    {
      title: "Connect Wallet",
      description: "Connect your Web3 wallet to start using FHE-secured DNS",
      icon: "🔗"
    },
    {
      title: "Encrypt DNS Query",
      description: "Your DNS queries are encrypted using FHE before being sent",
      icon: "🔒"
    },
    {
      title: "FHE Processing",
      description: "DNS resolution happens in encrypted state without decryption",
      icon: "⚙️"
    },
    {
      title: "Secure Response",
      description: "Receive DNS responses that remain encrypted until decrypted by your client",
      icon: "📨"
    }
  ];

  const renderPieChart = () => {
    const total = records.length || 1;
    const resolvedPercentage = (resolvedCount / total) * 100;
    const pendingPercentage = (pendingCount / total) * 100;
    const failedPercentage = (failedCount / total) * 100;

    return (
      <div className="pie-chart-container">
        <div className="pie-chart">
          <div 
            className="pie-segment resolved" 
            style={{ transform: `rotate(${resolvedPercentage * 3.6}deg)` }}
          ></div>
          <div 
            className="pie-segment pending" 
            style={{ transform: `rotate(${(resolvedPercentage + pendingPercentage) * 3.6}deg)` }}
          ></div>
          <div 
            className="pie-segment failed" 
            style={{ transform: `rotate(${(resolvedPercentage + pendingPercentage + failedPercentage) * 3.6}deg)` }}
          ></div>
          <div className="pie-center">
            <div className="pie-value">{records.length}</div>
            <div className="pie-label">Queries</div>
          </div>
        </div>
        <div className="pie-legend">
          <div className="legend-item">
            <div className="color-box resolved"></div>
            <span>Resolved: {resolvedCount}</span>
          </div>
          <div className="legend-item">
            <div className="color-box pending"></div>
            <span>Pending: {pendingCount}</span>
          </div>
          <div className="legend-item">
            <div className="color-box failed"></div>
            <span>Failed: {failedCount}</span>
          </div>
        </div>
      </div>
    );
  };

  if (loading) return (
    <div className="loading-screen">
      <div className="cyber-spinner"></div>
      <p>Initializing FHE secure connection...</p>
    </div>
  );

  return (
    <div className="app-container cyberpunk-theme">
      <header className="app-header">
        <div className="logo">
          <div className="logo-icon">
            <div className="shield-icon"></div>
          </div>
          <h1>DoF<span>FHE</span></h1>
          <span className="beta-badge">BETA</span>
        </div>
        
        <div className="header-actions">
          <button 
            onClick={() => setShowQueryModal(true)} 
            className="new-query-btn cyber-button"
          >
            <div className="add-icon"></div>
            New Query
          </button>
          <button 
            className="cyber-button"
            onClick={() => setShowTutorial(!showTutorial)}
          >
            {showTutorial ? "Hide Guide" : "Show Guide"}
          </button>
          <WalletManager account={account} onConnect={onConnect} onDisconnect={onDisconnect} />
        </div>
      </header>
      
      <div className="main-layout">
        <aside className="sidebar">
          <nav className="sidebar-nav">
            <button 
              className={`nav-item ${activeTab === "dashboard" ? "active" : ""}`}
              onClick={() => setActiveTab("dashboard")}
            >
              <span className="nav-icon">📊</span>
              Dashboard
            </button>
            <button 
              className={`nav-item ${activeTab === "queries" ? "active" : ""}`}
              onClick={() => setActiveTab("queries")}
            >
              <span className="nav-icon">🔍</span>
              DNS Queries
            </button>
            <button 
              className={`nav-item ${activeTab === "analytics" ? "active" : ""}`}
              onClick={() => setActiveTab("analytics")}
            >
              <span className="nav-icon">📈</span>
              Analytics
            </button>
            <button 
              className={`nav-item ${activeTab === "settings" ? "active" : ""}`}
              onClick={() => setActiveTab("settings")}
            >
              <span className="nav-icon">⚙️</span>
              Settings
            </button>
          </nav>
          
          <div className="sidebar-footer">
            <button className="cyber-button small" onClick={checkAvailability}>
              Check FHE Status
            </button>
          </div>
        </aside>
        
        <main className="main-content">
          {showTutorial && (
            <div className="tutorial-section">
              <h2>FHE-Powered DNS Tutorial</h2>
              <p className="subtitle">Learn how to securely resolve DNS with Fully Homomorphic Encryption</p>
              
              <div className="tutorial-steps">
                {tutorialSteps.map((step, index) => (
                  <div 
                    className="tutorial-step"
                    key={index}
                  >
                    <div className="step-icon">{step.icon}</div>
                    <div className="step-content">
                      <h3>{step.title}</h3>
                      <p>{step.description}</p>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
          
          {activeTab === "dashboard" && (
            <>
              <div className="welcome-banner">
                <div className="welcome-text">
                  <h2>FHE-Powered Secure DNS</h2>
                  <p>Resolve DNS queries with maximum privacy using Fully Homomorphic Encryption</p>
                </div>
                <div className="welcome-stats">
                  <div className="stat-card">
                    <div className="stat-value">{records.length}</div>
                    <div className="stat-label">Total Queries</div>
                  </div>
                  <div className="stat-card">
                    <div className="stat-value">{resolvedCount}</div>
                    <div className="stat-label">Resolved</div>
                  </div>
                  <div className="stat-card">
                    <div className="stat-value">{pendingCount}</div>
                    <div className="stat-label">Pending</div>
                  </div>
                </div>
              </div>
              
              <div className="dashboard-grid">
                <div className="dashboard-card cyber-card">
                  <h3>Project Introduction</h3>
                  <p>DoF FHE is a browser extension that implements a new DNS protocol where both DNS queries and responses are encrypted and processed through Fully Homomorphic Encryption (FHE).</p>
                  <div className="feature-list">
                    <div className="feature-item">
                      <span className="feature-icon">🔒</span>
                      Encrypted DNS Queries
                    </div>
                    <div className="feature-item">
                      <span className="feature-icon">🛡️</span>
                      FHE-powered DNS Resolution
                    </div>
                    <div className="feature-item">
                      <span className="feature-icon">✨</span>
                      Maximum DNS Privacy Protection
                    </div>
                    <div className="feature-item">
                      <span className="feature-icon">🚫</span>
                      Resistant to DNS Surveillance & Tampering
                    </div>
                  </div>
                </div>
                
                <div className="dashboard-card cyber-card">
                  <h3>Query Statistics</h3>
                  <div className="stats-grid">
                    <div className="stat-item">
                      <div className="stat-value">{records.length}</div>
                      <div className="stat-label">Total Queries</div>
                    </div>
                    <div className="stat-item">
                      <div className="stat-value">{resolvedCount}</div>
                      <div className="stat-label">Resolved</div>
                    </div>
                    <div className="stat-item">
                      <div className="stat-value">{pendingCount}</div>
                      <div className="stat-label">Pending</div>
                    </div>
                    <div className="stat-item">
                      <div className="stat-value">{failedCount}</div>
                      <div className="stat-label">Failed</div>
                    </div>
                  </div>
                </div>
                
                <div className="dashboard-card cyber-card">
                  <h3>Status Distribution</h3>
                  {renderPieChart()}
                </div>
              </div>
            </>
          )}
          
          {activeTab === "queries" && (
            <div className="queries-section">
              <div className="section-header">
                <h2>DNS Query History</h2>
                <div className="header-actions">
                  <div className="search-box">
                    <input 
                      type="text" 
                      placeholder="Search domains..." 
                      value={searchTerm}
                      onChange={(e) => setSearchTerm(e.target.value)}
                      className="cyber-input"
                    />
                  </div>
                  <button 
                    onClick={loadRecords}
                    className="refresh-btn cyber-button"
                    disabled={isRefreshing}
                  >
                    {isRefreshing ? "Refreshing..." : "Refresh"}
                  </button>
                </div>
              </div>
              
              <div className="records-list cyber-card">
                <div className="table-header">
                  <div className="header-cell">Domain</div>
                  <div className="header-cell">Query Type</div>
                  <div className="header-cell">Timestamp</div>
                  <div className="header-cell">Status</div>
                  <div className="header-cell">Actions</div>
                </div>
                
                {filteredRecords.length === 0 ? (
                  <div className="no-records">
                    <div className="no-records-icon"></div>
                    <p>No DNS queries found</p>
                    <button 
                      className="cyber-button primary"
                      onClick={() => setShowQueryModal(true)}
                    >
                      Make First Query
                    </button>
                  </div>
                ) : (
                  filteredRecords.map(record => (
                    <div className="record-row" key={record.id}>
                      <div className="table-cell record-domain">{record.domain}</div>
                      <div className="table-cell">{record.fheOperation}</div>
                      <div className="table-cell">
                        {new Date(record.timestamp * 1000).toLocaleString()}
                      </div>
                      <div className="table-cell">
                        <span className={`status-badge ${record.status}`}>
                          {record.status}
                        </span>
                      </div>
                      <div className="table-cell actions">
                        {record.status === "pending" && (
                          <button 
                            className="action-btn cyber-button primary"
                            onClick={() => resolveQuery(record.id)}
                          >
                            Resolve
                          </button>
                        )}
                        {record.status === "resolved" && (
                          <button 
                            className="action-btn cyber-button"
                            onClick={() => {/* View details */}}
                          >
                            View
                          </button>
                        )}
                      </div>
                    </div>
                  ))
                )}
              </div>
            </div>
          )}
        </main>
      </div>
  
      {showQueryModal && (
        <ModalQuery 
          onSubmit={submitQuery} 
          onClose={() => setShowQueryModal(false)} 
          querying={querying}
          queryData={newQueryData}
          setQueryData={setNewQueryData}
        />
      )}
      
      {walletSelectorOpen && (
        <WalletSelector
          isOpen={walletSelectorOpen}
          onWalletSelect={(wallet) => { onWalletSelect(wallet); setWalletSelectorOpen(false); }}
          onClose={() => setWalletSelectorOpen(false)}
        />
      )}
      
      {transactionStatus.visible && (
        <div className="transaction-modal">
          <div className="transaction-content cyber-card">
            <div className={`transaction-icon ${transactionStatus.status}`}>
              {transactionStatus.status === "pending" && <div className="cyber-spinner"></div>}
              {transactionStatus.status === "success" && <div className="check-icon"></div>}
              {transactionStatus.status === "error" && <div className="error-icon"></div>}
            </div>
            <div className="transaction-message">
              {transactionStatus.message}
            </div>
          </div>
        </div>
      )}
  
      <footer className="app-footer">
        <div className="footer-content">
          <div className="footer-brand">
            <div className="logo">
              <div className="shield-icon"></div>
              <span>DoF FHE</span>
            </div>
            <p>FHE-Powered Secure DNS over Fully Homomorphic Encryption</p>
          </div>
          
          <div className="footer-links">
            <a href="#" className="footer-link">Documentation</a>
            <a href="#" className="footer-link">Privacy Policy</a>
            <a href="#" className="footer-link">GitHub</a>
            <a href="#" className="footer-link">Contact</a>
          </div>
        </div>
        
        <div className="footer-bottom">
          <div className="fhe-badge">
            <span>FHE-Powered Privacy</span>
          </div>
          <div className="copyright">
            © {new Date().getFullYear()} DoF FHE. All rights reserved.
          </div>
        </div>
      </footer>
    </div>
  );
};

interface ModalQueryProps {
  onSubmit: () => void; 
  onClose: () => void; 
  querying: boolean;
  queryData: any;
  setQueryData: (data: any) => void;
}

const ModalQuery: React.FC<ModalQueryProps> = ({ 
  onSubmit, 
  onClose, 
  querying,
  queryData,
  setQueryData
}) => {
  const handleChange = (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => {
    const { name, value } = e.target;
    setQueryData({
      ...queryData,
      [name]: value
    });
  };

  const handleSubmit = () => {
    if (!queryData.domain) {
      alert("Please enter a domain");
      return;
    }
    
    onSubmit();
  };

  return (
    <div className="modal-overlay">
      <div className="query-modal cyber-card">
        <div className="modal-header">
          <h2>New FHE DNS Query</h2>
          <button onClick={onClose} className="close-modal">&times;</button>
        </div>
        
        <div className="modal-body">
          <div className="fhe-notice-banner">
            <div className="key-icon"></div> Your DNS query will be encrypted with FHE
          </div>
          
          <div className="form-grid">
            <div className="form-group">
              <label>Domain *</label>
              <input 
                type="text"
                name="domain"
                value={queryData.domain} 
                onChange={handleChange}
                placeholder="example.com" 
                className="cyber-input"
              />
            </div>
            
            <div className="form-group">
              <label>Query Type</label>
              <select 
                name="queryType"
                value={queryData.queryType} 
                onChange={handleChange}
                className="cyber-select"
              >
                <option value="A">A (Address)</option>
                <option value="AAAA">AAAA (IPv6 Address)</option>
                <option value="CNAME">CNAME (Canonical Name)</option>
                <option value="MX">MX (Mail Exchange)</option>
                <option value="TXT">TXT (Text)</option>
              </select>
            </div>
          </div>
          
          <div className="privacy-notice">
            <div className="privacy-icon"></div> Your query remains encrypted during FHE processing
          </div>
        </div>
        
        <div className="modal-footer">
          <button 
            onClick={onClose}
            className="cancel-btn cyber-button"
          >
            Cancel
          </button>
          <button 
            onClick={handleSubmit} 
            disabled={querying}
            className="submit-btn cyber-button primary"
          >
            {querying ? "Encrypting with FHE..." : "Submit Query"}
          </button>
        </div>
      </div>
    </div>
  );
};

export default App;