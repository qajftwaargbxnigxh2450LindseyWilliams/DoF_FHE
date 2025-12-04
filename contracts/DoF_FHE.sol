// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import { FHE, euint32, ebool, euint8 } from "@fhevm/solidity/lib/FHE.sol";
import { SepoliaConfig } from "@fhevm/solidity/config/ZamaConfig.sol";

contract DoF_FHE is SepoliaConfig {
    struct EncryptedDNSQuery {
        uint256 id;
        euint8[] encryptedDomain; // Encrypted domain name parts
        euint32 encryptedQueryType;
        uint256 timestamp;
        address requester;
    }

    struct EncryptedDNSResponse {
        uint256 queryId;
        euint8[] encryptedIP; // Encrypted IP address parts
        euint32 encryptedTTL;
        bool isRevealed;
    }

    mapping(uint256 => EncryptedDNSQuery) public dnsQueries;
    mapping(uint256 => EncryptedDNSResponse) public dnsResponses;
    uint256 public queryCount;
    
    mapping(uint256 => uint256) private requestToQueryId;
    mapping(address => bool) public authorizedResolvers;

    event QuerySubmitted(uint256 indexed id, address indexed requester);
    event ResponseAdded(uint256 indexed queryId);
    event QueryDecrypted(uint256 indexed id);
    event ResponseDecrypted(uint256 indexed queryId);

    modifier onlyResolver() {
        require(authorizedResolvers[msg.sender], "Not authorized resolver");
        _;
    }

    /// @notice Authorize a new DNS resolver
    function authorizeResolver(address resolver) public {
        authorizedResolvers[resolver] = true;
    }

    /// @notice Submit encrypted DNS query
    function submitQuery(
        euint8[] memory domainParts,
        euint32 queryType
    ) public {
        queryCount++;
        dnsQueries[queryCount] = EncryptedDNSQuery({
            id: queryCount,
            encryptedDomain: domainParts,
            encryptedQueryType: queryType,
            timestamp: block.timestamp,
            requester: msg.sender
        });

        emit QuerySubmitted(queryCount, msg.sender);
    }

    /// @notice Add encrypted DNS response
    function addResponse(
        uint256 queryId,
        euint8[] memory ipParts,
        euint32 ttl
    ) public onlyResolver {
        require(dnsQueries[queryId].id != 0, "Query not found");
        
        dnsResponses[queryId] = EncryptedDNSResponse({
            queryId: queryId,
            encryptedIP: ipParts,
            encryptedTTL: ttl,
            isRevealed: false
        });

        emit ResponseAdded(queryId);
    }

    /// @notice Request query decryption
    function requestQueryDecryption(uint256 queryId) public {
        require(dnsQueries[queryId].requester == msg.sender, "Not query owner");
        
        EncryptedDNSQuery storage query = dnsQueries[queryId];
        uint domainLength = query.encryptedDomain.length;
        
        bytes32[] memory ciphertexts = new bytes32[](domainLength + 1);
        for (uint i = 0; i < domainLength; i++) {
            ciphertexts[i] = FHE.toBytes32(query.encryptedDomain[i]);
        }
        ciphertexts[domainLength] = FHE.toBytes32(query.encryptedQueryType);

        uint256 reqId = FHE.requestDecryption(ciphertexts, this.decryptQuery.selector);
        requestToQueryId[reqId] = queryId;
    }

    /// @notice Decrypt query callback
    function decryptQuery(
        uint256 requestId,
        bytes memory cleartexts,
        bytes memory proof
    ) public {
        uint256 queryId = requestToQueryId[requestId];
        require(queryId != 0, "Invalid request");

        FHE.checkSignatures(requestId, cleartexts, proof);

        emit QueryDecrypted(queryId);
    }

    /// @notice Request response decryption
    function requestResponseDecryption(uint256 queryId) public {
        require(dnsQueries[queryId].requester == msg.sender, "Not query owner");
        require(!dnsResponses[queryId].isRevealed, "Already revealed");
        
        EncryptedDNSResponse storage response = dnsResponses[queryId];
        uint ipLength = response.encryptedIP.length;
        
        bytes32[] memory ciphertexts = new bytes32[](ipLength + 1);
        for (uint i = 0; i < ipLength; i++) {
            ciphertexts[i] = FHE.toBytes32(response.encryptedIP[i]);
        }
        ciphertexts[ipLength] = FHE.toBytes32(response.encryptedTTL);

        uint256 reqId = FHE.requestDecryption(ciphertexts, this.decryptResponse.selector);
        requestToQueryId[reqId] = queryId;
    }

    /// @notice Decrypt response callback
    function decryptResponse(
        uint256 requestId,
        bytes memory cleartexts,
        bytes memory proof
    ) public {
        uint256 queryId = requestToQueryId[requestId];
        require(queryId != 0, "Invalid request");

        FHE.checkSignatures(requestId, cleartexts, proof);

        dnsResponses[queryId].isRevealed = true;
        emit ResponseDecrypted(queryId);
    }

    /// @notice Get query info
    function getQueryInfo(uint256 queryId) public view returns (
        address requester,
        uint256 timestamp,
        bool hasResponse,
        bool isRevealed
    ) {
        EncryptedDNSQuery storage q = dnsQueries[queryId];
        EncryptedDNSResponse storage r = dnsResponses[queryId];
        return (
            q.requester,
            q.timestamp,
            r.queryId != 0,
            r.isRevealed
        );
    }

    /// @notice Get domain length for a query
    function getDomainLength(uint256 queryId) public view returns (uint256) {
        return dnsQueries[queryId].encryptedDomain.length;
    }

    /// @notice Get IP length for a response
    function getIPLength(uint256 queryId) public view returns (uint256) {
        return dnsResponses[queryId].encryptedIP.length;
    }
}