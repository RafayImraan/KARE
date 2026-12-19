// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

interface IKareSwapToken {
    function balanceOf(address owner) external view returns (uint256);
    function allowance(address owner, address spender) external view returns (uint256);
    function transfer(address to, uint256 amount) external returns (bool);
    function transferFrom(address from, address to, uint256 amount) external returns (bool);
    function approve(address spender, uint256 amount) external returns (bool);
}
interface IKareExactOutputRouter {
    function getAmountIn(address tokenIn, address tokenOut, uint256 amountOut) external view returns (uint256);
    function swapExactOutput(address tokenIn, address tokenOut, uint256 amountOut, uint256 maxAmountIn, address recipient) external returns (uint256);
}
interface IKareInvoiceSettlement {
    function invoices(bytes32 id) external view returns (address merchant, uint256 amount, uint64 expiry, bool paid, address token, bool cancelled);
    function payToken(bytes32 id) external;
}

/// @notice EXPERIMENTAL TESTNET ONLY. Atomic ERC-20 swap and settlement via a fixed router and Kare contract.
/// @dev Router prices/liquidity are not trusted or guaranteed. Not audited; no cross-chain functionality.
contract KareSwapPay {
    address public immutable settlement;
    address public immutable router;
    uint256 private locked = 1;
    event SwapPayment(bytes32 indexed invoiceId, address indexed payer, address indexed merchant, address tokenIn, address tokenOut, uint256 inputSpent, uint256 outputAmount);
    error InvalidConfiguration(); error InvalidInvoice(); error QuoteExceeded(); error TransferFailure(); error UnexpectedBalance(); error Reentrant();
    constructor(address settlement_, address router_) {
        if (settlement_.code.length == 0 || router_.code.length == 0 || settlement_ == router_) revert InvalidConfiguration();
        settlement = settlement_; router = router_;
    }
    modifier nonReentrant() { if (locked != 1) revert Reentrant(); locked = 2; _; locked = 1; }
    function _call(address token, bytes memory data) private {
        (bool ok, bytes memory result)=token.call(data);
        if (!ok || (result.length != 0 && (result.length != 32 || !abi.decode(result,(bool))))) revert TransferFailure();
    }
    /// @param maxInput User's hard cap in tokenIn base units; caller approves this contract, not the router.
    /// @param deadline User's quote deadline, in seconds since Unix epoch.
    function swapAndPay(bytes32 id, address tokenIn, uint256 maxInput, uint256 deadline) external nonReentrant {
        (address merchant,uint256 outputAmount,uint64 expiry,bool paid,address tokenOut,bool cancelled) = IKareInvoiceSettlement(settlement).invoices(id);
        if (merchant == address(0) || paid || cancelled || tokenOut == address(0) || tokenIn == tokenOut || tokenIn.code.length == 0 || outputAmount == 0 || block.timestamp > expiry || block.timestamp > deadline) revert InvalidInvoice();
        uint256 input = IKareExactOutputRouter(router).getAmountIn(tokenIn,tokenOut,outputAmount);
        if (input == 0 || input > maxInput) revert QuoteExceeded();
        _performSwap(tokenIn, tokenOut, input, outputAmount);
        _settle(id, tokenOut, outputAmount);
        emit SwapPayment(id,msg.sender,merchant,tokenIn,tokenOut,input,outputAmount);
    }
    function _performSwap(address tokenIn,address tokenOut,uint256 input,uint256 outputAmount) private {
        uint256 inBefore = IKareSwapToken(tokenIn).balanceOf(address(this));
        uint256 outBefore = IKareSwapToken(tokenOut).balanceOf(address(this));
        _call(tokenIn,abi.encodeCall(IKareSwapToken.transferFrom,(msg.sender,address(this),input)));
        if (IKareSwapToken(tokenIn).balanceOf(address(this)) != inBefore + input) revert UnexpectedBalance();
        _call(tokenIn,abi.encodeCall(IKareSwapToken.approve,(router,0)));
        _call(tokenIn,abi.encodeCall(IKareSwapToken.approve,(router,input)));
        uint256 used = IKareExactOutputRouter(router).swapExactOutput(tokenIn,tokenOut,outputAmount,input,address(this));
        _call(tokenIn,abi.encodeCall(IKareSwapToken.approve,(router,0)));
        if (used != input || IKareSwapToken(tokenIn).balanceOf(address(this)) != inBefore || IKareSwapToken(tokenOut).balanceOf(address(this)) != outBefore + outputAmount) revert UnexpectedBalance();
    }
    function _settle(bytes32 id,address tokenOut,uint256 amount) private {
        uint256 beforeBalance=IKareSwapToken(tokenOut).balanceOf(address(this));
        _call(tokenOut,abi.encodeCall(IKareSwapToken.approve,(settlement,0)));
        _call(tokenOut,abi.encodeCall(IKareSwapToken.approve,(settlement,amount)));
        IKareInvoiceSettlement(settlement).payToken(id);
        _call(tokenOut,abi.encodeCall(IKareSwapToken.approve,(settlement,0)));
        if (IKareSwapToken(tokenOut).balanceOf(address(this)) != beforeBalance-amount) revert UnexpectedBalance();
    }

}
