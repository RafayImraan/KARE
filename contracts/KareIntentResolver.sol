// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

interface IKareIntentStep {
    function Call(bytes calldata target, bytes4 selector, bytes[] calldata arguments, bytes[] calldata attributes) external;
}
interface IKareIntentVariable { function PaymentRecipient() external; }
interface IKareIntentFormula { function Constant(uint256 value) external; }
interface IKareIntentAttribute {
    function SpendsERC20(bytes calldata token, bytes calldata amountFormula, bytes calldata spender, bytes calldata recipient) external;
}

/// @notice Destination-chain, testnet-only, single-filler settlement for Kare intents.
/// @dev Source deposit verification remains an explicit off-chain assumption supplied by Kare's watcher.
contract KareIntentSettlement {
    struct Fill { address recipient; address token; uint256 amount; uint64 deadline; bytes32 sourceTxHash; uint256 sourceLogIndex; }
    address public immutable owner;
    mapping(bytes32 => bool) public filled;
    event IntentFilled(bytes32 indexed orderId, address indexed recipient, address token, uint256 amount, bytes32 sourceTxHash, uint256 sourceLogIndex);
    error Unauthorized(); error InvalidFill(); error AlreadyFilled(); error TransferFailed();
    constructor() { owner = msg.sender; }
    receive() external payable {}
    function fundNative() external payable { if (msg.sender != owner || msg.value == 0) revert Unauthorized(); }
    function fill(bytes32 orderId, address recipient, address token, uint256 amount, uint64 deadline, bytes32 sourceTxHash, uint256 sourceLogIndex) external {
        if (msg.sender != owner) revert Unauthorized();
        if (orderId == bytes32(0) || recipient == address(0) || amount == 0 || sourceTxHash == bytes32(0) || deadline < block.timestamp) revert InvalidFill();
        if (filled[orderId]) revert AlreadyFilled();
        filled[orderId] = true;
        if (token == address(0)) {
            if (address(this).balance < amount) revert TransferFailed();
            (bool ok,) = payable(recipient).call{value: amount}("");
            if (!ok) revert TransferFailed();
        } else {
            if (token.code.length == 0) revert InvalidFill();
            (bool beforeOk, bytes memory beforeData) = token.staticcall(abi.encodeWithSignature("balanceOf(address)", recipient));
            (bool callOk, bytes memory result) = token.call(abi.encodeWithSignature("transferFrom(address,address,uint256)", owner, recipient, amount));
            if (!callOk || (result.length != 0 && (result.length != 32 || !abi.decode(result, (bool))))) revert TransferFailed();
            (bool afterOk, bytes memory afterData) = token.staticcall(abi.encodeWithSignature("balanceOf(address)", recipient));
            if (!beforeOk || !afterOk || beforeData.length != 32 || afterData.length != 32 || abi.decode(afterData, (uint256)) - abi.decode(beforeData, (uint256)) != amount) revert TransferFailed();
        }
        emit IntentFilled(orderId, recipient, token, amount, sourceTxHash, sourceLogIndex);
    }
}

/// @notice Kare's ERC-7683 resolver for a verified source-deposit / destination-fill order.
contract KareIntentResolver {
    struct Assumption { string name; bytes data; }
    struct ResolvedOrder { bytes[] steps; bytes[] variables; bytes[] payments; Assumption[] assumptions; }
    struct Payload { uint256 destinationChainId; address settlement; bytes32 orderId; address recipient; address token; uint256 amount; uint64 fillDeadline; bytes32 sourceTxHash; uint256 sourceLogIndex; }
    error InvalidPayload();

    function resolve(bytes calldata payload) external view returns (ResolvedOrder memory resolved) {
        Payload memory p = abi.decode(payload, (Payload));
        if (p.destinationChainId != block.chainid || p.settlement.code.length == 0 || p.orderId == bytes32(0) || p.recipient == address(0) || p.amount == 0 || p.fillDeadline < block.timestamp || p.sourceTxHash == bytes32(0)) revert InvalidPayload();
        bytes[] memory args = new bytes[](7);
        args[0] = abi.encode("", p.orderId);
        args[1] = abi.encode("", p.recipient);
        args[2] = abi.encode("", p.token);
        args[3] = abi.encode("", p.amount);
        args[4] = abi.encode("", p.fillDeadline);
        args[5] = abi.encode("", p.sourceTxHash);
        args[6] = abi.encode("", p.sourceLogIndex);
        bytes[] memory attributes = new bytes[](p.token == address(0) ? 0 : 1);
        if (p.token != address(0)) {
            bytes memory tokenAddress = _interoperable(block.chainid, p.token);
            bytes memory settlementAddress = _interoperable(block.chainid, p.settlement);
            bytes memory recipientAddress = _interoperable(block.chainid, p.recipient);
            bytes memory formula = abi.encodeCall(IKareIntentFormula.Constant, (p.amount));
            attributes[0] = abi.encodeCall(IKareIntentAttribute.SpendsERC20, (tokenAddress, formula, settlementAddress, recipientAddress));
        }
        resolved.steps = new bytes[](1);
        resolved.steps[0] = abi.encodeCall(IKareIntentStep.Call, (_interoperable(block.chainid, p.settlement), KareIntentSettlement.fill.selector, args, attributes));
        resolved.variables = new bytes[](1);
        resolved.variables[0] = abi.encodeCall(IKareIntentVariable.PaymentRecipient, ());
        resolved.payments = new bytes[](0);
        resolved.assumptions = new Assumption[](1);
        resolved.assumptions[0] = Assumption("kare-source-deposit-verified", abi.encode(p.sourceTxHash, p.sourceLogIndex));
    }

    function _interoperable(uint256 chainId, address account) private pure returns (bytes memory) {
        uint256 n = chainId; uint256 length = 0; while (n != 0) { ++length; n >>= 8; }
        bytes memory chainReference = new bytes(length); n = chainId;
        for (uint256 i = length; i > 0; --i) { chainReference[i - 1] = bytes1(uint8(n)); n >>= 8; }
        return abi.encodePacked(bytes1(0x01), bytes2(0x0000), bytes1(uint8(length)), chainReference, bytes1(0x14), account);
    }
}
