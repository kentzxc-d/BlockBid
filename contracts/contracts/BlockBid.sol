// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

import "@openzeppelin/contracts/access/Ownable.sol";
import "@openzeppelin/contracts/token/ERC20/IERC20.sol";

contract BlockBid is Ownable {
    // Events for the Transparency Dashboard and Vouchers
    event BidCommitted(string acquisitionId, address indexed supplier, string bidHash, uint256 bondAmount, uint256 timestamp);
    event AwardFinalized(string acquisitionId, address indexed supplier, string winningBidHash, uint256 timestamp);
    event BidBondRefunded(string acquisitionId, address indexed supplier, uint256 amount, uint256 timestamp);
    event PaymentGuaranteeIssued(string acquisitionId, address indexed supplier, uint256 timestamp);
    event AcquisitionCancelled(string acquisitionId, uint256 timestamp);

    uint256 public constant MIN_REFUND_LOCK_DURATION = 1 days;
    uint256 public constant MAX_REFUND_LOCK_DURATION = 365 days;
    uint256 public constant MAX_AUTO_REFUND_BIDDERS = 20;

    IERC20 public phpbToken;
    uint256 public refundLockDuration = 120 days;
    uint256 public minBondAmount = 1e18;

    // Mappings
    // acquisitionId => (supplier => bidHash)
    mapping(string => mapping(address => string)) public acquisitionBids;
    // acquisitionId => (supplier => hasBid)
    mapping(string => mapping(address => bool)) public hasBid;
    // acquisitionId => (supplier => amount of PHPB locked)
    mapping(string => mapping(address => uint256)) public lockedBonds;
    // acquisitionId => winningSupplier
    mapping(string => address) public acquisitionWinners;
    // acquisitionId => list of suppliers who bid
    mapping(string => address[]) public acquisitionBiddersList;
    // acquisitionId => delivery confirmed (voucher issued)
    mapping(string => bool) public deliveryConfirmed;
    // acquisitionId => timestamp of award
    mapping(string => uint256) public awardedAt;
    // acquisitionId => cancelled flag
    mapping(string => bool) public acquisitionCancelled;

    // We assume the ICT Head is the owner of this contract for the pilot test.
    constructor(address _phpbTokenAddress) Ownable(msg.sender) {
        require(_phpbTokenAddress != address(0), "Invalid token address");
        phpbToken = IERC20(_phpbTokenAddress);
    }

    /**
     * @dev Sets the lock duration before a winner can claim a refund (Default 120 days)
     */
    function setRefundLockDuration(uint256 _duration) public onlyOwner {
        require(
            _duration >= MIN_REFUND_LOCK_DURATION && _duration <= MAX_REFUND_LOCK_DURATION,
            "Refund lock duration out of bounds"
        );
        refundLockDuration = _duration;
    }

    /**
     * @dev Sets the minimum bid bond amount required to commit a bid (Default 1 PHPB)
     */
    function setMinBondAmount(uint256 _minBondAmount) external onlyOwner {
        require(_minBondAmount > 0, "Min bond must be greater than 0");
        minBondAmount = _minBondAmount;
    }

    /**
     * @dev Supplier commits a bid hash and locks 1% PHPB Bid Bond
     */
    function commitBid(string calldata _acquisitionId, string calldata _bidHash, uint256 _bondAmount) external {
        require(bytes(_acquisitionId).length > 0, "Acquisition ID cannot be empty");
        require(bytes(_bidHash).length > 0, "Bid hash cannot be empty");
        require(!acquisitionCancelled[_acquisitionId], "Acquisition cancelled");
        require(acquisitionWinners[_acquisitionId] == address(0), "Acquisition already awarded");
        require(!hasBid[_acquisitionId][msg.sender], "Already bid on this acquisition");
        require(_bondAmount >= minBondAmount, "Bond below minimum");

        // Follow Checks-Effects-Interactions before external token transfer
        hasBid[_acquisitionId][msg.sender] = true;
        acquisitionBids[_acquisitionId][msg.sender] = _bidHash;
        lockedBonds[_acquisitionId][msg.sender] = _bondAmount;
        acquisitionBiddersList[_acquisitionId].push(msg.sender);

        // Transfer PHPB tokens from supplier to this contract (Supplier must approve first)
        require(phpbToken.transferFrom(msg.sender, address(this), _bondAmount), "Token transfer failed. Check allowance.");

        emit BidCommitted(_acquisitionId, msg.sender, _bidHash, _bondAmount, block.timestamp);
    }

    /**
     * @dev ICT Head finalizes the award, selects winner, and auto-refunds up to MAX_AUTO_REFUND_BIDDERS losers
     */
    function finalizeAward(string calldata _acquisitionId, address _supplier, string calldata _winningBidHash) external onlyOwner {
        require(bytes(_acquisitionId).length > 0, "Acquisition ID cannot be empty");
        require(!acquisitionCancelled[_acquisitionId], "Acquisition cancelled");
        require(acquisitionWinners[_acquisitionId] == address(0), "Acquisition already awarded");
        require(hasBid[_acquisitionId][_supplier], "Winner did not submit a bid");
        require(
            bytes(_winningBidHash).length > 0 &&
                keccak256(bytes(acquisitionBids[_acquisitionId][_supplier])) == keccak256(bytes(_winningBidHash)),
            "Winning bid hash mismatch"
        );

        acquisitionWinners[_acquisitionId] = _supplier;
        awardedAt[_acquisitionId] = block.timestamp;

        // Bounded auto-refund loop keeps finalizeAward gas O(1); remaining losers pull via claimLoserRefund
        address[] storage bidders = acquisitionBiddersList[_acquisitionId];
        uint256 limit = bidders.length < MAX_AUTO_REFUND_BIDDERS ? bidders.length : MAX_AUTO_REFUND_BIDDERS;
        for (uint256 i = 0; i < limit; i++) {
            address bidder = bidders[i];
            if (bidder != _supplier) {
                uint256 bondAmount = lockedBonds[_acquisitionId][bidder];
                if (bondAmount > 0) {
                    lockedBonds[_acquisitionId][bidder] = 0; // Prevent re-entrancy
                    require(phpbToken.transfer(bidder, bondAmount), "Refund transfer failed");
                    emit BidBondRefunded(_acquisitionId, bidder, bondAmount, block.timestamp);
                }
            }
        }

        emit AwardFinalized(_acquisitionId, _supplier, _winningBidHash, block.timestamp);
    }

    /**
     * @dev Allows losing bidders (beyond auto-refund cap) or any bidder on a cancelled acquisition to pull their bond
     */
    function claimLoserRefund(string calldata _acquisitionId) external {
        require(bytes(_acquisitionId).length > 0, "Acquisition ID cannot be empty");
        bool isCancelled = acquisitionCancelled[_acquisitionId];
        address winner = acquisitionWinners[_acquisitionId];
        require(isCancelled || (winner != address(0) && winner != msg.sender), "Not eligible for loser refund");

        uint256 bondAmount = lockedBonds[_acquisitionId][msg.sender];
        require(bondAmount > 0, "No locked bond to refund");

        lockedBonds[_acquisitionId][msg.sender] = 0;
        require(phpbToken.transfer(msg.sender, bondAmount), "Refund transfer failed");

        emit BidBondRefunded(_acquisitionId, msg.sender, bondAmount, block.timestamp);
    }

    /**
     * @dev ICT Head cancels an un-awarded acquisition so committed bidders can pull-refund their bonds
     */
    function cancelAcquisition(string calldata _acquisitionId) external onlyOwner {
        require(bytes(_acquisitionId).length > 0, "Acquisition ID cannot be empty");
        require(acquisitionWinners[_acquisitionId] == address(0), "Acquisition already awarded");
        require(!acquisitionCancelled[_acquisitionId], "Acquisition already cancelled");

        acquisitionCancelled[_acquisitionId] = true;
        emit AcquisitionCancelled(_acquisitionId, block.timestamp);
    }

    /**
     * @dev Winner claims their refund if the government delays NTP beyond 120 days
     */
    function claimWinnerRefund(string memory _acquisitionId) public {
        require(acquisitionWinners[_acquisitionId] == msg.sender, "Only the winner can claim this refund");
        require(!deliveryConfirmed[_acquisitionId], "Delivery already confirmed, bond is secured");
        require(awardedAt[_acquisitionId] > 0, "Acquisition not awarded yet");
        require(block.timestamp >= awardedAt[_acquisitionId] + refundLockDuration, "Refund lock period has not expired yet");

        uint256 bondAmount = lockedBonds[_acquisitionId][msg.sender];
        require(bondAmount > 0, "No locked bond to refund");

        lockedBonds[_acquisitionId][msg.sender] = 0; // Prevent re-entrancy
        require(phpbToken.transfer(msg.sender, bondAmount), "Refund transfer failed");

        emit BidBondRefunded(_acquisitionId, msg.sender, bondAmount, block.timestamp);
    }

    /**
     * @dev ICT Head confirms delivery, releases winner's bond, and issues the Digital Payment Guarantee Voucher.
     */
    function confirmDelivery(string calldata _acquisitionId) external onlyOwner {
        require(acquisitionWinners[_acquisitionId] != address(0), "Acquisition not awarded yet");
        require(!deliveryConfirmed[_acquisitionId], "Delivery already confirmed");

        deliveryConfirmed[_acquisitionId] = true;
        address winner = acquisitionWinners[_acquisitionId];

        uint256 bondAmount = lockedBonds[_acquisitionId][winner];
        if (bondAmount > 0) {
            lockedBonds[_acquisitionId][winner] = 0;
            require(phpbToken.transfer(winner, bondAmount), "Winner bond refund failed");
            emit BidBondRefunded(_acquisitionId, winner, bondAmount, block.timestamp);
        }

        emit PaymentGuaranteeIssued(_acquisitionId, winner, block.timestamp);
    }
}
